/**
 * Defines shared JSX and ESLint-scope shapes and helpers for reading JSX props.
 * It matches configured trigger attributes, resolves statically analyzable
 * object spreads, and flags spreads whose contents cannot be determined so
 * callers can treat uncertain props conservatively.
 */
import type { Rule } from "eslint";
import type * as ESTree from "estree";

export interface JSXAttributeNode extends ESTree.BaseNode {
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
    object?: { type: string; name?: string };
    property?: { type: string; name?: string };
  };
  attributes: JSXAttributeOrSpread[];
}

interface ScopeDef {
  type: string;
  node: ESTree.Node;
}

export interface ScopeVariable {
  name: string;
  defs: ScopeDef[];
  identifiers?: ESTree.Node[];
}

interface ESLintScope {
  variables: ScopeVariable[];
  upper: ESLintScope | null;
}

export interface TriggeredProps {
  matchedProps: string[];
  hasUnknownSpread: boolean;
}

/** Gets the ESLint scope containing a node using the available version-compatible API. */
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

/** Collects matching direct and statically resolved spread props, excluding configured names. */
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

    const spread = getStaticSpreadProperties(
      attribute.argument,
      scope,
      new Set()
    );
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

/** Matches an exact attribute name or a prefix pattern ending in an asterisk. */
function matchesTrigger(name: string, patterns: string[]): boolean {
  return patterns.some((pattern) =>
    pattern.endsWith("*")
      ? name.startsWith(pattern.slice(0, -1))
      : name === pattern
  );
}

/** Extracts property names from object literals and uniquely resolved object bindings. */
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
  // Multiple definitions make it unclear which initializer supplies the spread value.
  if (definitions.length !== 1) return { names: new Set(), unknown: true };
  const definition = definitions[0].node as ESTree.Node & {
    init?: ESTree.Node | null;
  };
  if (definition.type === "VariableDeclarator" && definition.init) {
    return getStaticSpreadProperties(definition.init, scope, nextVisited);
  }
  return { names: new Set(), unknown: true };
}

/** Finds a variable by walking from the current ESLint scope through its parents. */
function findScopeVariable(
  scope: ESLintScope | null,
  name: string
): ScopeVariable | undefined {
  let current = scope;
  while (current) {
    const variable = current.variables?.find(
      (candidate) => candidate.name === name
    );
    if (variable) return variable;
    current = current.upper;
  }
  return undefined;
}

/** Returns the static name of an identifier or string-literal property key. */
export function getStaticPropertyName(
  key: ESTree.Node
): string | undefined {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") {
    return key.value;
  }
  return undefined;
}
