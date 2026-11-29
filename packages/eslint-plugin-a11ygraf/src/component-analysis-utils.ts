/**
 * Provides shared ESTree utilities used to inspect components: safe AST walking,
 * JSX element and literal-attribute lookup, return-statement collection, and
 * component function and prop-binding resolution. Centralizing these operations
 * keeps the boundary analyzers consistent when handling nested functions and
 * destructured, rest, or locally aliased props.
 */
import type * as ESTree from "estree";
import { getStaticPropertyName, type JSXAttributeNode, type JSXOpeningElementNode } from "./jsx-props.js";

export interface ComponentPropBindings {
  propsObjectName?: string;
  restName?: string;
  explicitNames: Map<string, string>;
  excludedFromRest: Set<string>;
  derivedRests?: Map<string, Set<string>>;
}

/** Maps a props parameter to its object, rest, and explicitly destructured local bindings. */
export function getComponentPropBindings(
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

/** Adds direct destructuring aliases of the component's props object or rest binding. */
export function addLocalPropBindings(
  body: ESTree.Node,
  bindings: ComponentPropBindings
): void {
  if (body.type !== "BlockStatement") return;
  for (const statement of body.body) {
    if (statement.type !== "VariableDeclaration") continue;
    for (const declaration of statement.declarations) {
      if (declaration.id.type !== "ObjectPattern" ||
          declaration.init?.type !== "Identifier" ||
          (declaration.init.name !== bindings.propsObjectName &&
           declaration.init.name !== bindings.restName)) continue;
      const derived = getComponentPropBindings(declaration.id);
      if (!derived) continue;
      for (const [prop, local] of derived.explicitNames) {
        if (declaration.init.name !== bindings.restName || !bindings.excludedFromRest.has(prop)) {
          bindings.explicitNames.set(prop, local);
        }
      }
      if (derived.restName) {
        bindings.derivedRests ??= new Map();
        bindings.derivedRests.set(derived.restName, new Set([
          ...(declaration.init.name === bindings.restName ? bindings.excludedFromRest : []),
          ...derived.excludedFromRest,
        ]));
      }
    }
  }
}

/** Visits AST nodes while skipping nested functions and non-node metadata. */
export function walkASTNodes(
  root: unknown,
  visit: (node: Record<string, unknown>) => boolean | void
): void {
  if (!root || typeof root !== "object") return;
  const node = root as Record<string, unknown>;
  if (
    typeof node.type !== "string" ||
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  ) {
    return;
  }
  if (visit(node) === false) return;

  for (const [key, child] of Object.entries(node)) {
    if (
      ["parent", "loc", "range", "leadingComments", "trailingComments"].includes(
        key
      )
    ) {
      continue;
    }
    const descendants = Array.isArray(child) ? child : [child];
    for (const descendant of descendants) {
      if (
        descendant &&
        typeof descendant === "object" &&
        "type" in descendant
      ) {
        walkASTNodes(descendant, visit);
      }
    }
  }
}

/** Reads a JSX attribute when its value is a string literal, directly or in an expression. */
export function getStaticJSXAttributeString(
  openingElement: JSXOpeningElementNode,
  name: string
): string | undefined {
  const attribute = openingElement.attributes.find(
    (item) => item.type === "JSXAttribute" && item.name?.name === name
  ) as JSXAttributeNode | undefined;
  const value = attribute?.value as
    | {
        type?: string;
        value?: unknown;
        expression?: { type: string; value?: unknown };
      }
    | null
    | undefined;
  if (value?.type === "Literal" && typeof value.value === "string") {
    return value.value;
  }
  if (
    value?.type === "JSXExpressionContainer" &&
    value.expression?.type === "Literal" &&
    typeof value.expression.value === "string"
  ) {
    return value.expression.value;
  }
  return undefined;
}

/** Collects JSX opening elements encountered in a node, stopping at each opening element. */
export function getJSXOpeningElements(node: ESTree.Node): JSXOpeningElementNode[] {
  const openings: JSXOpeningElementNode[] = [];
  walkASTNodes(node, (current) => {
    if (current.type !== "JSXOpeningElement") return;
    openings.push(current as unknown as JSXOpeningElementNode);
    return false;
  });
  return openings;
}

/** Gets explicit returns from a block body or wraps an expression-bodied function as a return. */
export function getComponentReturnStatements(
  body: ESTree.Node
): ESTree.ReturnStatement[] {
  const returns: ESTree.ReturnStatement[] = [];
  if (body.type === "BlockStatement") {
    walkASTNodes(body, (node) => {
      if (node.type !== "ReturnStatement") return;
      returns.push(node as unknown as ESTree.ReturnStatement);
      return false;
    });
  } else {
    returns.push({
      type: "ReturnStatement",
      argument: body,
    } as unknown as ESTree.ReturnStatement);
  }

  return returns;
}

/** Extracts a supported function node from a declaration, variable, or wrapper call (e.g. forwardRef/memo). */
export function getFunctionNode(
  defNode: ESTree.Node | null | undefined
): ESTree.Function | null {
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