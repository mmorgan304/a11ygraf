import type { Rule } from "eslint";
import type * as ESTree from "estree";
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import type {
  BarrierRule,
  TargetRequirements,
} from "./barrier-rule-config.js";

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

export interface JSXOpeningElementNode extends ESTree.BaseNode {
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
  identifiers?: ESTree.Node[];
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

export interface TriggeredProps {
  matchedProps: string[];
  hasUnknownSpread: boolean;
}

export function getCurrentScope(
  context: Rule.RuleContext,
  node: Rule.Node
): ESLintScope | null {
  const sourceCode = context.sourceCode || (context as any).getSourceCode?.();
  return (
    typeof (context as any).getScope === "function"
      ? (context as any).getScope()
      : sourceCode?.getScope(node)
  ) as unknown as ESLintScope | null;
}

export function getTriggeredProps(
  attributes: JSXAttributeOrSpread[],
  triggerAttributes: string[],
  scope: ESLintScope | null,
  excludeAttributes: string[] = []
): TriggeredProps {
  const names = new Set<string>();
  let hasUnknownSpread = false;
  for (const attribute of attributes) {
    if (attribute.type === "JSXAttribute") {
      const name = attribute.name?.name;
      if (
        name &&
        matchesTrigger(name, triggerAttributes) &&
        !matchesTrigger(name, excludeAttributes)
      ) {
        names.add(name);
      }
      continue;
    }

    const spread = getStaticSpreadProperties(attribute.argument, scope, new Set());
    spread.names.forEach((name) => {
      if (
        matchesTrigger(name, triggerAttributes) &&
        !matchesTrigger(name, excludeAttributes)
      ) {
        names.add(name);
      }
    });
    hasUnknownSpread ||= spread.unknown;
  }
  return { matchedProps: [...names], hasUnknownSpread };
}

function matchesTrigger(name: string, patterns: string[]): boolean {
  return patterns.some((pattern) =>
    pattern.endsWith("*")
      ? name.startsWith(pattern.slice(0, -1))
      : name === pattern
  );
}

function getStaticSpreadProperties(
  expression: ESTree.Node,
  scope: ESLintScope | null,
  visited: Set<string>
): { names: Set<string>; unknown: boolean } {
  if (expression.type === "ObjectExpression") {
    const names = new Set<string>();
    let unknown = false;
    for (const property of expression.properties) {
      if (property.type === "SpreadElement") {
        const spread = getStaticSpreadProperties(
          property.argument,
          scope,
          visited
        );
        spread.names.forEach((name) => names.add(name));
        unknown ||= spread.unknown;
      } else {
        const name = getStaticPropertyName(property.key);
        if (name) names.add(name);
        else unknown = true;
      }
    }
    return { names, unknown };
  }
  if (expression.type !== "Identifier" || visited.has(expression.name)) {
    return { names: new Set(), unknown: true };
  }

  const variable = findScopeVariable(scope, expression.name);
  if (!variable) return { names: new Set(), unknown: true };
  const nextVisited = new Set(visited);
  nextVisited.add(expression.name);
  const definitions = variable.defs || [];
  if (definitions.length !== 1) return { names: new Set(), unknown: true };
  const definition = definitions[0].node as ESTree.Node & {
    init?: ESTree.Node | null;
  };
  if (definition.type === "VariableDeclarator" && definition.init) {
    return getStaticSpreadProperties(definition.init, scope, nextVisited);
  }
  return { names: new Set(), unknown: true };
}

function findScopeVariable(
  scope: ESLintScope | null,
  name: string
): ScopeVariable | undefined {
  let current = scope;
  while (current) {
    const variable = current.variables?.find((candidate) => candidate.name === name);
    if (variable) return variable;
    current = current.upper;
  }
  return undefined;
}

function getStaticPropertyName(key: ESTree.Node): string | undefined {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") {
    return key.value;
  }
  return undefined;
}

export function evaluateBoundaryPassthrough(
  context: Rule.RuleContext,
  node: Rule.Node,
  tagName: string,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"]
): BoundaryEvaluationResult {
  const currentFilePath = context.filename || (context as any).getFilename?.();
  let currentScope = getCurrentScope(context, node);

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
        matchedProps,
        evaluation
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
      matchedProps,
      evaluation
    ),
    definitionFilePath: currentFilePath,
  };
}

export function resolveAndEvaluateImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"] = {
    boundaryCheck: "restSpreadOrForwardRef",
  }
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
        ...checkComponentPassthrough(candidateNode, matchedProps, evaluation),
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
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"] = {
    boundaryCheck: "restSpreadOrForwardRef",
  }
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

  const boundaryCheck = evaluation?.boundaryCheck;
  if (
    boundaryCheck !== "restSpreadOrForwardRef" &&
    boundaryCheck !== "explicitPropBinding"
  ) {
    return {
      status: "unverified",
      reason: `unsupported boundary check "${String(boundaryCheck)}"`,
    };
  }

  const bindings = getComponentPropBindings(fnNode.params[0]);
  if (!bindings) {
    return {
      status: "unverified",
      reason: "component parameter shape is not supported",
    };
  }

  const propsToCheck =
    evaluation?.requiredTargetProps?.filter((prop) =>
      matchedProps.includes(prop)
    ) || matchedProps;
  const returnStatements = getComponentReturnStatements(fnNode.body);
  if (returnStatements.length === 0) {
    return {
      status: "unverified",
      reason: "component has no return expression to inspect",
    };
  }

  const returnResults = returnStatements.map((ret) =>
    !ret.argument
      ? "forwarded"
      : forwardsPropsInExpression(
          ret.argument,
          propsToCheck,
          bindings,
          boundaryCheck,
          evaluation?.targetRequirements
        )
  );
  if (returnResults.includes("blocked")) return { status: "blocked" };
  if (returnResults.includes("unverified")) {
    return {
      status: "unverified",
      reason: "returned JSX has no supported intrinsic target to verify",
    };
  }
  return { status: "forwarded" };
}

interface ComponentPropBindings {
  propsObjectName?: string;
  restName?: string;
  explicitNames: Map<string, string>;
  excludedFromRest: Set<string>;
}

function getComponentPropBindings(
  parameter: ESTree.Node
): ComponentPropBindings | null {
  if (parameter.type === "Identifier") {
    return {
      propsObjectName: parameter.name,
      explicitNames: new Map(),
      excludedFromRest: new Set(),
    };
  }

  if (parameter.type !== "ObjectPattern") return null;

  const explicitNames = new Map<string, string>();
  const excludedFromRest = new Set<string>();
  let restName: string | undefined;
  for (const property of parameter.properties) {
    if (property.type === "RestElement") {
      if (property.argument.type !== "Identifier") return null;
      restName = property.argument.name;
      continue;
    }
    if (property.type !== "Property") continue;
    const propName = getStaticPropertyName(property.key);
    if (!propName) continue;
    excludedFromRest.add(propName);
    const value =
      property.value.type === "AssignmentPattern"
        ? property.value.left
        : property.value;
    if (value.type === "Identifier") {
      explicitNames.set(propName, value.name);
    }
  }

  return { restName, explicitNames, excludedFromRest };
}

type ForwardingCheck = "forwarded" | "blocked" | "unverified";

function forwardsPropsInExpression(
  expression: ESTree.Node,
  props: string[],
  bindings: ComponentPropBindings,
  boundaryCheck: NonNullable<BarrierRule["evaluation"]>["boundaryCheck"],
  targetRequirements: TargetRequirements
): ForwardingCheck {
  if (isNullishExpression(expression)) return "forwarded";
  if (expression.type === "ConditionalExpression") {
    const consequent = forwardsPropsInExpression(
      expression.consequent,
      props,
      bindings,
      boundaryCheck,
      targetRequirements
    );
    const alternate = forwardsPropsInExpression(
      expression.alternate,
      props,
      bindings,
      boundaryCheck,
      targetRequirements
    );
    if (consequent === "blocked" || alternate === "blocked") return "blocked";
    if (consequent === "unverified" || alternate === "unverified") {
      return "unverified";
    }
    return "forwarded";
  }

  const openings = getJSXOpeningElements(expression);
  const intrinsicTargets = openings.filter((opening) =>
    isIntrinsicElement(opening.name?.name)
  );
  if (intrinsicTargets.length === 0) {
    return "unverified";
  }

  if (props.length === 0) {
    return intrinsicTargets.some((target) =>
      target.attributes.some(
        (attribute) =>
          attribute.type === "JSXSpreadAttribute" &&
          attribute.argument.type === "Identifier" &&
          (attribute.argument.name === bindings.restName ||
            attribute.argument.name === bindings.propsObjectName)
      )
    )
      ? "forwarded"
      : "blocked";
  }

  const propResults = props.map((propName) => {
    const targetResults = intrinsicTargets
      .filter((target) =>
        isSuitableTarget(
          target,
          propName,
          targetRequirements
        )
      )
      .map((target) =>
      getTargetPropForwardingStatus(target, propName, bindings)
    );
    if (targetResults.length === 0) return "blocked";
    if (targetResults.includes("forwarded")) return "forwarded";
    if (targetResults.includes("unverified")) return "unverified";
    return "blocked";
  });
  if (propResults.includes("blocked")) return "blocked";
  if (propResults.includes("unverified")) return "unverified";
  return "forwarded";
}

function getTargetPropForwardingStatus(
  target: JSXOpeningElementNode,
  propName: string,
  bindings: ComponentPropBindings
): ForwardingCheck {
  const expectedLocalName = bindings.explicitNames.get(propName);
  let status: ForwardingCheck | undefined;
  for (const attribute of target.attributes) {
    if (attribute.type === "JSXSpreadAttribute") {
      if (
        attribute.argument.type === "Identifier" &&
        attribute.argument.name === bindings.propsObjectName
      ) {
        status = "forwarded";
      } else if (
        attribute.argument.type === "Identifier" &&
        attribute.argument.name === bindings.restName
      ) {
        if (!bindings.excludedFromRest.has(propName)) status = "forwarded";
      } else {
        status = "unverified";
      }
      continue;
    }
    const valueContainer = (attribute as JSXAttributeNode).value as
      | { type: string; expression?: ESTree.Node }
      | null
      | undefined;
    if (attribute.name?.name !== propName) continue;
    if (
      valueContainer?.type !== "JSXExpressionContainer" ||
      !valueContainer.expression
    ) {
      status = "blocked";
      continue;
    }
    const value = valueContainer.expression;
    if (value.type === "Identifier") {
      status = value.name === expectedLocalName ? "forwarded" : "unverified";
      continue;
    }
    if (
      bindings.propsObjectName &&
      value.type === "MemberExpression" &&
      !value.computed &&
      value.object.type === "Identifier" &&
      value.object.name === bindings.propsObjectName &&
      value.property.type === "Identifier"
    ) {
      status = value.property.name === propName ? "forwarded" : "unverified";
      continue;
    }
    if (
      bindings.propsObjectName &&
      value.type === "MemberExpression" &&
      value.computed &&
      value.object.type === "Identifier" &&
      value.object.name === bindings.propsObjectName &&
      value.property.type === "Literal"
    ) {
      status = value.property.value === propName ? "forwarded" : "unverified";
      continue;
    }
    status = value.type === "Literal" ? "blocked" : "unverified";
  }
  return status || "blocked";
}

function getJSXOpeningElements(node: ESTree.Node): JSXOpeningElementNode[] {
  const openings: JSXOpeningElementNode[] = [];
  const walk = (current: ESTree.Node | null | undefined) => {
    if (!current) return;
    if ((current as any).type === "JSXOpeningElement") {
      openings.push(current as unknown as JSXOpeningElementNode);
      return;
    }
    if (
      current.type === "FunctionDeclaration" ||
      current.type === "FunctionExpression" ||
      current.type === "ArrowFunctionExpression"
    ) {
      return;
    }
    for (const key of Object.keys(current)) {
      if (["parent", "loc", "range", "leadingComments", "trailingComments"].includes(key)) continue;
      const child = (current as any)[key];
      if (Array.isArray(child)) {
        child.forEach((item) => {
          if (item && typeof item.type === "string") walk(item);
        });
      } else if (child && typeof child.type === "string") {
        walk(child);
      }
    }
  };
  walk(node);
  return openings;
}

function isIntrinsicElement(name: string | undefined): boolean {
  return Boolean(name && /^[a-z]/.test(name));
}

function isSuitableTarget(
  opening: JSXOpeningElementNode,
  propName: string,
  targetRequirements: TargetRequirements
): boolean {
  const requirement = targetRequirements?.[propName];
  if (!requirement) return true;

  const elementMatches = requirement.elements?.includes(opening.name?.name || "");
  const roleAttribute = opening.attributes.find(
    (attribute) =>
      attribute.type === "JSXAttribute" &&
      attribute.name?.name === "role"
  ) as JSXAttributeNode | undefined;
  const roleValue = roleAttribute?.value as
    | { type?: string; value?: unknown; expression?: { type?: string; value?: unknown } }
    | null
    | undefined;
  const role =
    roleValue?.type === "Literal" && typeof roleValue.value === "string"
      ? roleValue.value
      : roleValue?.type === "JSXExpressionContainer" &&
          roleValue.expression?.type === "Literal" &&
          typeof roleValue.expression.value === "string"
        ? roleValue.expression.value
        : undefined;
  const roleMatches = role !== undefined && requirement.roles?.includes(role);
  const hasElementRequirements = requirement.elements !== undefined;
  const hasRoleRequirements = requirement.roles !== undefined;

  if (hasElementRequirements && hasRoleRequirements) {
    return Boolean(elementMatches || roleMatches);
  }
  if (hasElementRequirements) return Boolean(elementMatches);
  if (hasRoleRequirements) return Boolean(roleMatches);
  return true;
  return false;
}

function isNullishExpression(node: ESTree.Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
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
