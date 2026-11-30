/**
 * Analyzes JSX return expressions to determine whether component props reach
 * suitable native elements. It recognizes direct bindings, props and rest
 * spreads, nested component forwarding, target element or role requirements,
 * and limited conditional and dynamic patterns. Results distinguish confirmed
 * forwarding or blocking from cases that static analysis cannot verify.
 */
import type * as ESTree from "estree";
import type { BarrierRule, TargetRequirements } from "./barrier-rule-config.js";
import type { JSXAttributeNode, JSXOpeningElementNode } from "./jsx-props.js";
import {
  getJSXOpeningElements,
  walkASTNodes,
  type ComponentPropBindings,
} from "./component-analysis-utils.js";

export type ForwardingCheck = "forwarded" | "blocked" | "unverified";

/** Checks a JSX return expression against the component's prop bindings and target requirements. */
export function forwardsPropsInExpression(
  expression: ESTree.Node,
  props: string[],
  bindings: ComponentPropBindings,
  boundaryCheck: NonNullable<BarrierRule["evaluation"]>["boundaryCheck"],
  targetRequirements: TargetRequirements,
  followChild?: (target: JSXOpeningElementNode, prop: string, childProp: string) => ForwardingCheck,
  nativeProp?: string,
  knownValue?: string | number | boolean,
  recordTarget?: (target: JSXOpeningElementNode, prop: string) => void,
  knownValues?: ReadonlyMap<string, string | number | boolean | undefined>
): ForwardingCheck {
  if (isNullishExpression(expression)) return "forwarded";
  if (expression.type === "ConditionalExpression") {
    const consequent = forwardsPropsInExpression(
      expression.consequent,
      props,
      bindings,
      boundaryCheck,
      targetRequirements,
      followChild,
      nativeProp,
      knownValue,
      recordTarget,
      knownValues
    );
    const alternate = forwardsPropsInExpression(
      expression.alternate,
      props,
      bindings,
      boundaryCheck,
      targetRequirements,
      followChild,
      nativeProp,
      knownValue,
      recordTarget,
      knownValues
    );
    if (consequent === "blocked" || alternate === "blocked") return "blocked";
    if (consequent === "unverified" || alternate === "unverified") {
      return "unverified";
    }
    return "forwarded";
  }

  const openings = getJSXOpeningElements(expression);

  const targets =
    props.length === 0
      ? openings
      : openings.filter((opening) =>
          isIntrinsicElement(opening.name?.name)
        );

  if (targets.length === 0 && (props.length === 0 || !followChild)) {
    return "unverified";
  }

  if (props.length === 0) {
    const hasComponentPropsSpread = (target: JSXOpeningElementNode) =>
      target.attributes.some(
        (attribute) =>
          attribute.type === "JSXSpreadAttribute" &&
          attribute.argument.type === "Identifier" &&
          (attribute.argument.name === bindings.restName ||
            attribute.argument.name === bindings.propsObjectName)
      );
    if (
      targets.some(
        (target) =>
          isIntrinsicElement(target.name?.name) && hasComponentPropsSpread(target)
      )
    ) {
      return "forwarded";
    }
    return "blocked";
  }

  // Every requested prop must reach an acceptable target on the inspected render paths.
  const propResults = props.map((propName) => {
    const targetResults = targets
      .filter((target) =>
        isSuitableTarget(target, nativeProp || propName, targetRequirements)
      )
      .map((target) => {
        const status = getTargetPropForwardingStatus(target, nativeProp || propName, bindings, propName, knownValues?.get(propName) ?? knownValue);
        if (status === "forwarded") recordTarget?.(target, nativeProp || propName);
        return status;
      });
    const conditionalForwarding = hasConditionalForwarding(expression, propName, bindings);
    if (targetResults.includes("forwarded")) return conditionalForwarding ? "unverified" : "forwarded";
    if (targetResults.includes("unverified")) return "unverified";
    const childResults: ForwardingCheck[] = [];
    for (const target of openings) {
      if (isIntrinsicElement(target.name?.name)) continue;
      const childProps = new Set([propName]);
      for (const attribute of target.attributes) {
        if (attribute.type === "JSXAttribute" && attribute.name?.name &&
            getTargetPropForwardingStatus(
              { ...target, attributes: [attribute] },
              attribute.name.name,
              bindings,
              propName
            ) === "forwarded") {
          childProps.add(attribute.name.name);
        }
      }
      for (const childProp of childProps) {
        const status = getTargetPropForwardingStatus(target, childProp, bindings, propName);
        if (status === "forwarded") {
          childResults.push(followChild ? followChild(target, propName, childProp) : "unverified");
        } else if (status === "unverified") {
          childResults.push("unverified");
        }
      }
    }
    if (childResults.includes("forwarded")) return conditionalForwarding ? "unverified" : "forwarded";
    if (childResults.includes("unverified")) return "unverified";
    // Dynamic calls may render a forwarding target, but their behavior cannot be confirmed statically.
    if (hasDynamicForwarding(expression, propName, bindings)) return "unverified";
    if (childResults.includes("blocked")) return "blocked";
    if (targets.length === 0) return "unverified";
    return "blocked";
  });
  if (propResults.includes("blocked")) return "blocked";
  if (propResults.includes("unverified")) return "unverified";
  return "forwarded";
}

/** Checks whether a JSX target receives a requested prop from its matching component binding. */
function getTargetPropForwardingStatus(
  target: JSXOpeningElementNode,
  propName: string,
  bindings: ComponentPropBindings,
  sourceProp = propName,
  knownValue?: string | number | boolean
): ForwardingCheck {
  const expectedLocalName = bindings.explicitNames.get(sourceProp);
  let status: ForwardingCheck | undefined;
  for (const attribute of target.attributes) {
    if (attribute.type === "JSXSpreadAttribute") {
      if (
        attribute.argument.type === "Identifier" &&
        attribute.argument.name === bindings.propsObjectName
      ) {
        status = propName === sourceProp ? "forwarded" : "unverified";
      } else if (
        attribute.argument.type === "Identifier" &&
        attribute.argument.name === bindings.restName
      ) {
        if (!bindings.excludedFromRest.has(propName)) {
          status = propName === sourceProp ? "forwarded" : "unverified";
        }
      } else if (
        attribute.argument.type === "Identifier" &&
        bindings.derivedRests?.has(attribute.argument.name)
      ) {
        if (!bindings.derivedRests.get(attribute.argument.name)?.has(propName)) {
          status = propName === sourceProp ? "forwarded" : "unverified";
        }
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
      const literal = attribute.value as unknown as { type?: string; value?: unknown } | null | undefined;
      const value = literal?.type === "Literal" ? literal.value : literal == null ? true : undefined;
      status = matchesKnownValue(propName, knownValue, value) ? "forwarded" : "blocked";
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
      status = value.property.name === sourceProp ? "forwarded" : "unverified";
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
      status = value.property.value === sourceProp ? "forwarded" : "unverified";
      continue;
    }
    status = value.type === "Literal"
      ? matchesKnownValue(propName, knownValue, value.value) ? "forwarded" : "blocked"
      : "unverified";
  }
  return status || "blocked";
}

/** Compares a known caller value with a literal value on the rendered target. */
function matchesKnownValue(prop: string, known: string | number | boolean | undefined, value: unknown): boolean {
  if (known === undefined || (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")) return false;
  // ARIA values are serialized as strings, while other props retain their primitive type.
  return prop.startsWith("aria-") ? String(known) === String(value) : known === value;
}

/** Detects forwarding in a conditional or logical branch that makes the overall result uncertain. */
function hasConditionalForwarding(
  expression: ESTree.Node,
  prop: string,
  bindings: ComponentPropBindings
): boolean {
  let conditional = false;
  walkASTNodes(expression, (node) => {
    if (node.type !== "ConditionalExpression" && node.type !== "LogicalExpression") return;
    const branch = node as unknown as ESTree.Node;
    conditional ||= getJSXOpeningElements(branch).some((opening) => {
      if (getTargetPropForwardingStatus(opening, prop, bindings) === "forwarded") return true;
      return opening.attributes.some((attribute) =>
        attribute.type === "JSXAttribute" && attribute.name?.name &&
        getTargetPropForwardingStatus({ ...opening, attributes: [attribute] }, attribute.name.name, bindings, prop) === "forwarded"
      );
    });
    return false;
  });
  return conditional;
}

/** Finds forwarding inside callback functions passed to dynamic calls. */
function hasDynamicForwarding(
  expression: ESTree.Node,
  prop: string,
  bindings: ComponentPropBindings
): boolean {
  let possible = false;
  walkASTNodes(expression, (node) => {
    if (node.type !== "CallExpression") return;
    const call = node as unknown as ESTree.CallExpression;
    for (const argument of call.arguments) {
      if (argument.type !== "ArrowFunctionExpression" && argument.type !== "FunctionExpression") continue;
      possible ||= getJSXOpeningElements(argument.body).some((opening) =>
        opening.attributes.some((attribute) => {
          const targetProp = attribute.type === "JSXAttribute" ? attribute.name?.name : prop;
          return targetProp && getTargetPropForwardingStatus(
            { ...opening, attributes: [attribute] }, targetProp, bindings, prop
          ) === "forwarded";
        })
      );
    }
  });
  return possible;
}

/** Distinguishes lowercase intrinsic JSX tags from component identifiers. */
function isIntrinsicElement(name: string | undefined): boolean {
  return Boolean(name && /^[a-z]/.test(name));
}

/** Applies any configured element or role constraints to a candidate forwarding target. */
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
}

/** Recognizes null and undefined render branches, which do not render a target to forward to. */
function isNullishExpression(node: ESTree.Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

/** Finds component return statements while excluding returns inside nested functions. */
