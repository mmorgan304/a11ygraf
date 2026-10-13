import type { Rule } from "eslint";
import type * as ESTree from "estree";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import rulesConfig from "./a11y-barrier-rules.json" with {type: "json"};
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
    allowImportedBoundaries?: boolean;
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

interface BoundaryEvaluationResult {
  isForwarding: boolean;
  definitionFilePath: string;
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

    return {
JSXOpeningElement(node: Rule.Node) {
        const jsxNode = node as unknown as JSXOpeningElementNode;
        const tagName = jsxNode.name?.name;
        if (!tagName) return;

        // Safely extract current file path across ESLint versions
        const safeCurrentFilePath =
          currentFilePath ||
          context.filename ||
          (typeof (context as any).getFilename === "function"
            ? (context as any).getFilename()
            : "") ||
          "UnknownFile.tsx";

        for (const ruleSpec of rulesConfig.rules as BarrierRule[]) {
          if (!new RegExp(ruleSpec.match.componentPattern).test(tagName)) continue;

          // Extract matching prop names with strict type narrowing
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

          // 1. Evaluate component boundary across local scope OR imported file AST
          const { isForwarding, definitionFilePath } = evaluateBoundaryPassthrough(
            context,
            node,
            tagName,
            matchedProps,
            ruleSpec
          );

          // Fall back safely if definitionFilePath or safeCurrentFilePath is undefined
          const safeDefFilePath = definitionFilePath || safeCurrentFilePath;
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
            status: isForwarding ? "pass" : "violation",
            failureReason: isForwarding
              ? undefined
              : `${ruleSpec.name}: missing passthrough for [${matchedProps.join(", ")}]`,
          });

          recordEdge({
            id: `e-${callerId}-${componentId}-${ruleSpec.id}-${node.loc?.start.line}-${node.loc?.start.column}`,
            source: callerId,
            target: componentId,
            passedAttributes: matchedProps,
            passthroughStatus: isForwarding ? "forwarded" : "swallowed",
            line: node.loc?.start.line,
            column: node.loc?.start.column,
          });

          // 3. Report ESLint Violation
          if (!isForwarding) {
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
  matchedProps: string[],
  ruleSpec: BarrierRule
): BoundaryEvaluationResult {
  const currentFilePath = context.filename || (context as any).getFilename?.();

  // Safely retrieve scope across ESLint < 8.40 and ESLint >= 8.40 / 9.x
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
    return { isForwarding: false, definitionFilePath: currentFilePath };
  }

  const defNode = variable.defs[0].node as Rule.Node & {
    parent?: { source?: { value?: string } };
    imported?: { name?: string };
  };

  // If component is imported from another file, cross-reference that file's AST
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
        matchedProps,
        ruleSpec
      );
    }
    return {
      isForwarding: ruleSpec.evaluation?.allowImportedBoundaries ?? false,
      definitionFilePath: currentFilePath,
    };
  }

  return {
    isForwarding: checkComponentPassthrough(defNode as unknown as ESTree.Node, matchedProps),
    definitionFilePath: currentFilePath,
  };
}

function resolveAndEvaluateImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string,
  matchedProps: string[],
  ruleSpec: BarrierRule
): BoundaryEvaluationResult {
  const resolvedPath = resolveFilePath(path.dirname(currentFilePath), importSource);
  if (!resolvedPath) {
    return {
      isForwarding: ruleSpec.evaluation?.allowImportedBoundaries ?? false,
      definitionFilePath: currentFilePath,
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
        isForwarding: checkComponentPassthrough(candidateNode, matchedProps),
        definitionFilePath: resolvedPath,
      };
    }
  } catch {
    // If parsing fails, fall back to default
  }

  return {
    isForwarding: ruleSpec.evaluation?.allowImportedBoundaries ?? false,
    definitionFilePath: resolvedPath,
  };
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

function checkComponentPassthrough(defNode: ESTree.Node, matchedProps: string[]): boolean {
  const fnNode = getFunctionNode(defNode);
  if (!fnNode || !fnNode.params || fnNode.params.length === 0) return false;

  const firstParam = fnNode.params[0];

  // Case 1: Undestructured props parameter (e.g. (props) => ... or (props, ref) => ...)
  if (firstParam.type === "Identifier") {
    return true;
  }

  // Case 2: Destructured props object (e.g. ({ htmlFor, id, ...props }) => ...)
  if (firstParam.type === "ObjectPattern" && firstParam.properties) {
    // 2a. Check for rest parameter spread (...props)
    const hasRestElement = firstParam.properties.some((prop) => prop.type === "RestElement");
    if (hasRestElement) return true;

    // 2b. Check for explicit destructuring & forwarding of ALL matched trigger attributes
    const destructuredPropNames = new Set<string>();
    for (const prop of firstParam.properties) {
      if (prop.type === "Property" && prop.key.type === "Identifier") {
        destructuredPropNames.add(prop.key.name);
      }
    }

    const allPropsDestructured = matchedProps.every((propName) =>
      destructuredPropNames.has(propName)
    );

    if (!allPropsDestructured) return false;

    // Verify the destructured props are actually used inside the component body/JSX
    const fnBodyString = JSON.stringify(fnNode.body);
    return matchedProps.every((propName) => fnBodyString.includes(propName));
  }

  return false;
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
    // Handle React.forwardRef((props, ref) => ...) or React.memo(...)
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