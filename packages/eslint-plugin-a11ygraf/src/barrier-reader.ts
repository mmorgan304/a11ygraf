import type { Rule } from "eslint";
import type * as ESTree from "estree";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import rulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { registerGraphExporter, recordNode, recordEdge } from "./graph-exporter.js";

// --- Rule Specification Interface ---
export interface BarrierRule {
  id: string;
  name: string;
  severity: "error" | "warning";
  match: {
    componentPattern: string;
    triggerAttributes: string[];
  };
  evaluation?: {
    boundaryCheck?: "restSpread" | "explicitBinding" | string;
  };
  description?: string;
  message: string;
}

// --- Typed JSX AST Extensions ---
interface JSXAttributeNode extends ESTree.BaseNode {
  type: "JSXAttribute";
  name?: {
    type: "JSXIdentifier";
    name: string;
  };
  value?: ESTree.Node | null;
}

interface JSXSpreadAttributeNode extends ESTree.BaseNode {
  type: "JSXSpreadAttribute";
  argument: ESTree.Node;
}

type JSXAttributeOrSpread = JSXAttributeNode | JSXSpreadAttributeNode;

interface JSXOpeningElementNode extends ESTree.BaseNode {
  type: "JSXOpeningElement";
  name?: {
    type: "JSXIdentifier" | string;
    name?: string;
  };
  attributes: JSXAttributeOrSpread[];
}

// --- Typed ESLint Scope Interfaces ---
interface ScopeDef {
  type: string;
  node: ESTree.Node;
}

interface ScopeVariable {
  name: string;
  defs: ScopeDef[];
}

interface ESLintScope {
  variables: ScopeVariable[];
  upper: ESLintScope | null;
}

export type BoundaryStatus = "forwarded" | "blocked" | "unverified";

export interface BoundaryEvaluationResult {
  status: BoundaryStatus;
  definitionFilePath: string;
  reason?: string;
}

// --- Main ESLint RuleModule ---
const rule: Rule.RuleModule = {
  meta: {
    type: "problem",
    messages: Object.fromEntries(
      rulesConfig.rules.map((r) => [r.id, r.message])
    ),
  },

  create(context) {
    registerGraphExporter();
    const currentFilePath = context.filename;

    const safeCurrentFilePath =
      currentFilePath ||
      context.filename ||
      (typeof (context as any).getFilename === "function"
        ? (context as any).getFilename()
        : "") ||
      "UnknownFile.tsx";

    function auditComponentDefinition(fnNode: ESTree.Function) {
      const parent = (fnNode as any).parent;
      let componentName: string | undefined;

      if (fnNode.type === "FunctionDeclaration" && fnNode.id?.name) {
        componentName = fnNode.id.name;
      } else if (parent && parent.type === "VariableDeclarator" && parent.id?.type === "Identifier") {
        componentName = parent.id.name;
      }

      if (!componentName || !/^[A-Z]/.test(componentName)) return;

      const firstParam = fnNode.params?.[0];
      if (!firstParam || firstParam.type !== "ObjectPattern") return;

      const restProp = firstParam.properties?.find((p) => p.type === "RestElement");
      if (!restProp) return;

      const evaluation = checkComponentPassthrough(
        fnNode as unknown as ESTree.Node,
        []
      );
      if (evaluation.status === "unverified") return;

      const componentId = `${safeCurrentFilePath}::${componentName}`;
      const defFileName = path.basename(safeCurrentFilePath);

      recordNode({
        id: componentId,
        label: `${componentName} (${defFileName})`,
        type: "component",
        filePath: safeCurrentFilePath,
        status: evaluation.status === "forwarded" ? "pass" : "violation",
        failureReason:
          evaluation.status === "blocked"
            ? "missing-prop-passthrough: rest props dropped in render branch"
            : undefined,
      });

      if (evaluation.status === "blocked") {
        context.report({
          node: fnNode as unknown as Rule.Node,
          messageId: "missing-prop-passthrough",
          data: {
            tagName: componentName,
            matchedProps: "rest props (...props)",
          },
        });
      }
    }

    return {
      // 1. Direct Component Definition Audit (Fires when linting component files directly)
      FunctionDeclaration(node: Rule.Node) {
        auditComponentDefinition(node as unknown as ESTree.FunctionDeclaration);
      },
      FunctionExpression(node: Rule.Node) {
        auditComponentDefinition(node as unknown as ESTree.FunctionExpression);
      },
      ArrowFunctionExpression(node: Rule.Node) {
        auditComponentDefinition(node as unknown as ESTree.ArrowFunctionExpression);
      },

      // 2. Call-site & Boundary Traversal Auditor
      JSXOpeningElement(node: Rule.Node) {
        const jsxNode = node as unknown as JSXOpeningElementNode;
        const tagName = jsxNode.name?.name;
        if (!tagName) return;

        for (const ruleSpec of rulesConfig.rules as BarrierRule[]) {
          if (!new RegExp(ruleSpec.match.componentPattern).test(tagName)) continue;

          const matchedProps = jsxNode.attributes
            .filter((attr): attr is JSXAttributeNode => attr.type === "JSXAttribute")
            .map((attr) => attr.name?.name)
            .filter((attrName): attrName is string =>
              Boolean(
                attrName &&
                  ruleSpec.match.triggerAttributes.some((pattern) =>
                    pattern.endsWith("*")
                      ? attrName.startsWith(pattern.slice(0, -1))
                      : attrName === pattern
                  )
              )
            );

          if (matchedProps.length === 0) continue;

          const evaluation = evaluateBoundaryPassthrough(
            context,
            node,
            tagName,
            matchedProps
          );
          const safeDefFilePath =
            evaluation.definitionFilePath || safeCurrentFilePath;
          const callerId = `${safeCurrentFilePath}::Caller`;
          const componentId = `${safeDefFilePath}::${tagName}`;
          const defFileName = path.basename(safeDefFilePath || "");

          recordNode({
            id: callerId,
            label: path.basename(safeCurrentFilePath || ""),
            type: "page",
            filePath: safeCurrentFilePath,
            status: "neutral",
          });

          recordNode({
            id: componentId,
            label: `${tagName} (${defFileName})`,
            type: "component",
            filePath: safeDefFilePath,
            status:
              evaluation.status === "forwarded"
                ? "pass"
                : evaluation.status === "blocked"
                ? "violation"
                : "unverified",
            failureReason:
              evaluation.status === "blocked"
                ? `${ruleSpec.name}: missing passthrough for [${matchedProps.join(", ")}]`
                : evaluation.status === "unverified"
                ? `${ruleSpec.name}: ${evaluation.reason || "boundary could not be analyzed"}`
                : undefined,
          });

          recordEdge({
            id: `e-${callerId}-${componentId}-${ruleSpec.id}-${node.loc?.start.line}-${node.loc?.start.column}`,
            source: callerId,
            target: componentId,
            passedAttributes: matchedProps,
            passthroughStatus:
              evaluation.status === "forwarded"
                ? "forwarded"
                : evaluation.status === "blocked"
                ? "swallowed"
                : "unverified",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });

          if (evaluation.status === "blocked") {
            context.report({
              node,
              messageId: ruleSpec.id,
              data: {
                tagName,
                matchedProps: matchedProps.join(", "),
              },
            });
          }
        }
      },
    };
  },
};

// --- Scope & Boundary Traversal Helpers ---

function evaluateBoundaryPassthrough(
  context: Rule.RuleContext,
  node: Rule.Node,
  tagName: string,
  matchedProps: string[]
): BoundaryEvaluationResult {
  const currentFilePath = context.filename || (context as any).getFilename?.();

  const sourceCode = context.sourceCode || (context as any).getSourceCode?.();
  let currentScope = (
    typeof (context as any).getScope === "function"
      ? (context as any).getScope()
      : sourceCode?.getScope(node)
  ) as unknown as ESLintScope | null;

  let variable: ScopeVariable | undefined;

  while (currentScope) {
    if (currentScope.variables) {
      variable = currentScope.variables.find((v) => v.name === tagName);
      if (variable) break;
    }
    currentScope = currentScope.upper;
  }

  if (!variable || !variable.defs || variable.defs.length === 0) {
    return {
      status: "unverified",
      definitionFilePath: currentFilePath,
      reason: "component definition could not be resolved",
    };
  }

  const defNode = variable.defs[0].node as Rule.Node & {
    parent?: { source?: { value?: string } };
    imported?: { name?: string };
  };

  if (defNode.type === "ImportSpecifier" || defNode.type === "ImportDefaultSpecifier") {
    const importSource = defNode.parent?.source?.value;
    if (importSource && typeof importSource === "string") {
      const importedName =
        defNode.type === "ImportSpecifier" && defNode.imported?.name
          ? defNode.imported.name
          : tagName;

      return resolveAndEvaluateImportedComponent(
        currentFilePath,
        importSource,
        importedName,
        matchedProps
      );
    }
    return {
      status: "unverified",
      definitionFilePath: currentFilePath,
      reason: "import source could not be read from the component import",
    };
  }

  return {
    ...checkComponentPassthrough(
      defNode as unknown as ESTree.Node,
      matchedProps
    ),
    definitionFilePath: currentFilePath,
  };
}

export function resolveAndEvaluateImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string,
  matchedProps: string[]
): BoundaryEvaluationResult {
  const resolvedPath = resolveFilePath(path.dirname(currentFilePath), importSource);
  if (!resolvedPath) {
    return {
      status: "unverified",
      definitionFilePath: currentFilePath,
      reason: `import "${importSource}" could not be resolved`,
    };
  }

  try {
    const code = fs.readFileSync(resolvedPath, "utf-8");
    const ast = parse(code, {
      jsx: true,
      loc: true,
      range: true,
    }) as unknown as ESTree.Program;

    const candidateNode = findComponentNodeInAST(ast, exportedName);

    if (candidateNode) {
      return {
        ...checkComponentPassthrough(candidateNode, matchedProps),
        definitionFilePath: resolvedPath,
      };
    }
    return {
      status: "unverified",
      definitionFilePath: resolvedPath,
      reason: `component "${exportedName}" was not found as a supported export`,
    };
  } catch (error) {
    return {
      status: "unverified",
      definitionFilePath: resolvedPath,
      reason: `imported component could not be parsed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

function findComponentNodeInAST(ast: ESTree.Program, exportedName: string): ESTree.Node | null {
  for (const statement of ast.body) {
    if (statement.type === "ExportNamedDeclaration" && statement.declaration) {
      const decl = statement.declaration;
      if (decl.type === "FunctionDeclaration" && decl.id?.name === exportedName) {
        return decl;
      }
      if (decl.type === "VariableDeclaration") {
        for (const vDecl of decl.declarations) {
          if (vDecl.id.type === "Identifier" && vDecl.id.name === exportedName) {
            return vDecl;
          }
        }
      }
    } else if (statement.type === "FunctionDeclaration" && statement.id?.name === exportedName) {
      return statement;
    } else if (statement.type === "VariableDeclaration") {
      for (const vDecl of statement.declarations) {
        if (vDecl.id.type === "Identifier" && vDecl.id.name === exportedName) {
          return vDecl;
        }
      }
    }
  }
  return null;
}

function resolveFilePath(baseDir: string, relativePath: string): string | null {
  const candidate = path.resolve(baseDir, relativePath);
  const extensions = [".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"];

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  for (const ext of extensions) {
    const withExt = candidate + ext;
    if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
      return withExt;
    }
  }

  return null;
}

export function checkComponentPassthrough(
  defNode: ESTree.Node,
  matchedProps: string[]
): Pick<BoundaryEvaluationResult, "status" | "reason"> {
  const fnNode = getFunctionNode(defNode);
  if (!fnNode) {
    return {
      status: "unverified",
      reason: "component definition is not a supported function",
    };
  }
  if (!fnNode.params || fnNode.params.length === 0) {
    return { status: "blocked" };
  }

  const firstParam = fnNode.params[0];

  // Case 1: Undestructured props parameter (e.g. (props) => ...)
  if (firstParam.type === "Identifier") {
    const propsName = firstParam.name;
    const returnStatements = getComponentReturnStatements(fnNode.body);
    if (returnStatements.length === 0) {
      return {
        status: "unverified",
        reason: "component has no return expression to inspect",
      };
    }

    const forwardsEveryReturn = returnStatements.every((ret) => {
      if (!ret.argument) return true;
      return hasSpreadOrUsageInJSX(ret.argument, propsName, matchedProps);
    });
    return { status: forwardsEveryReturn ? "forwarded" : "blocked" };
  }

  // Case 2: Destructured props object (e.g. ({ className, ...props }) => ...)
  if (firstParam.type === "ObjectPattern" && firstParam.properties) {
    const restProp = firstParam.properties.find((prop) => prop.type === "RestElement") as ESTree.RestElement | undefined;

    if (restProp && restProp.argument && restProp.argument.type === "Identifier") {
      const restParamName = restProp.argument.name;
      const returnStatements = getComponentReturnStatements(fnNode.body);
      if (returnStatements.length === 0) {
        return {
          status: "unverified",
          reason: "component has no return expression to inspect",
        };
      }

      // Verify EVERY return statement forwards the rest parameter
      const forwardsEveryReturn = returnStatements.every((ret) => {
        if (!ret.argument) return true;
        // Allow return null / undefined as valid non-rendering branches
        if (ret.argument.type === "Literal" && ret.argument.value === null) return true;
        if (ret.argument.type === "Identifier" && ret.argument.name === "undefined") return true;

        return hasSpreadInJSX(ret.argument, restParamName);
      });
      return { status: forwardsEveryReturn ? "forwarded" : "blocked" };
    }

    if (matchedProps.length > 0) {
      const destructuredPropNames = new Set<string>();
      for (const prop of firstParam.properties) {
        if (prop.type === "Property" && prop.key && prop.key.type === "Identifier") {
          destructuredPropNames.add(prop.key.name);
        }
      }

      const allPropsDestructured = matchedProps.every((propName) =>
        destructuredPropNames.has(propName)
      );

      if (!allPropsDestructured) return { status: "blocked" };

      const returnStatements = getComponentReturnStatements(fnNode.body);
      if (returnStatements.length === 0) {
        return {
          status: "unverified",
          reason: "component has no return expression to inspect",
        };
      }

      const forwardsEveryReturn = returnStatements.every((ret) => {
        if (!ret.argument) return true;
        return matchedProps.every((propName) =>
          hasExplicitPropInJSX(ret.argument!, propName)
        );
      });
      return { status: forwardsEveryReturn ? "forwarded" : "blocked" };
    }
  }

  return {
    status: "unverified",
    reason: "component parameter shape is not supported",
  };
}

function getComponentReturnStatements(body: ESTree.Node): ESTree.ReturnStatement[] {
  const returns: ESTree.ReturnStatement[] = [];

  function walk(node: ESTree.Node | null | undefined) {
    if (!node) return;

    if (node.type === "ReturnStatement") {
      returns.push(node as ESTree.ReturnStatement);
      return;
    }

    // Do NOT enter nested function bodies (callbacks, event handlers, etc.)
    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      return;
    }

    for (const key of Object.keys(node)) {
      if (key === "parent" || key === "loc" || key === "range" || key === "leadingComments" || key === "trailingComments") continue;
      const child = (node as any)[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item && typeof item === "object" && typeof item.type === "string") {
            walk(item);
          }
        }
      } else if (child && typeof child === "object" && typeof child.type === "string") {
        walk(child);
      }
    }
  }

  if (body.type === "BlockStatement") {
    walk(body);
  } else {
    returns.push({
      type: "ReturnStatement",
      argument: body,
    } as unknown as ESTree.ReturnStatement);
  }

  return returns;
}

function hasSpreadInJSX(node: ESTree.Node, restParamName: string): boolean {
  if (node.type === "ConditionalExpression") {
    return (
      hasSpreadInJSX(node.consequent, restParamName) &&
      hasSpreadInJSX(node.alternate, restParamName)
    );
  }

  let found = false;

  function walk(current: ESTree.Node | null | undefined) {
    if (!current || found) return;

    if ((current as any).type === "JSXSpreadAttribute") {
      const arg = (current as any).argument;
      if (arg && arg.type === "Identifier" && arg.name === restParamName) {
        found = true;
        return;
      }
    }

    for (const key of Object.keys(current)) {
      if (key === "parent" || key === "loc" || key === "range" || key === "leadingComments" || key === "trailingComments") continue;
      const child = (current as any)[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item && typeof item === "object" && typeof item.type === "string") {
            walk(item);
          }
        }
      } else if (child && typeof child === "object" && typeof child.type === "string") {
        walk(child);
      }
    }
  }

  walk(node);
  return found;
}

function hasExplicitPropInJSX(node: ESTree.Node, propName: string): boolean {
  let found = false;

  function walk(current: ESTree.Node | null | undefined) {
    if (!current || found) return;

    if (current.type as any === "JSXAttribute") {
      const attrName = (current as any).name;
      if (attrName && attrName.type === "JSXIdentifier" && attrName.name === propName) {
        found = true;
        return;
      }
    }

    for (const key of Object.keys(current)) {
      if (key === "parent" || key === "loc" || key === "range" || key === "leadingComments" || key === "trailingComments") continue;
      const child = (current as any)[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item && typeof item === "object" && typeof item.type === "string") {
            walk(item);
          }
        }
      } else if (child && typeof child === "object" && typeof child.type === "string") {
        walk(child);
      }
    }
  }

  walk(node);
  return found;
}

function hasSpreadOrUsageInJSX(node: ESTree.Node, propsName: string, matchedProps: string[]): boolean {
  if (hasSpreadInJSX(node, propsName)) return true;
  return matchedProps.every((propName) => hasExplicitPropInJSX(node, propName));
}

function getFunctionNode(defNode: ESTree.Node | null | undefined): ESTree.Function | null {
  if (!defNode) return null;

  if (
    defNode.type === "FunctionDeclaration" ||
    defNode.type === "FunctionExpression" ||
    defNode.type === "ArrowFunctionExpression"
  ) {
    return defNode as ESTree.Function;
  }

  if (defNode.type === "VariableDeclarator" && defNode.init) {
    const init = defNode.init;
    if (
      init.type === "ArrowFunctionExpression" ||
      init.type === "FunctionExpression"
    ) {
      return init as ESTree.Function;
    }
    if (init.type === "CallExpression" && init.arguments.length > 0) {
      const firstArg = init.arguments[0];
      if (
        firstArg.type === "ArrowFunctionExpression" ||
        firstArg.type === "FunctionExpression"
      ) {
        return firstArg as ESTree.Function;
      }
    }
  }

  return null;
}

export default rule;