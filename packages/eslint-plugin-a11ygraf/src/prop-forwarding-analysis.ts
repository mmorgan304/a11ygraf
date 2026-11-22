/** Checks whether component props flow through JSX expressions to suitable targets. */
import type * as ESTree from "estree";
import type { BarrierRule, TargetRequirements } from "./barrier-rule-config.js";
import type { JSXAttributeNode, JSXOpeningElementNode } from "./jsx-props.js";
import {
  getJSXOpeningElements,
  type ComponentPropBindings,
} from "./component-analysis-utils.js";

export type ForwardingCheck = "forwarded" | "blocked" | "unverified";

/** Checks a JSX return expression against the component's prop bindings and target requirements. */
export function forwardsPropsInExpression(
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

  const targets =
    props.length === 0
      ? openings
      : openings.filter((opening) =>
          isIntrinsicElement(opening.name?.name)
        );

  if (targets.length === 0) {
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

  const propResults = props.map((propName) => {
    const targetResults = targets
      .filter((target) =>
        isSuitableTarget(target, propName, targetRequirements)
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

/** Checks whether a JSX target receives a requested prop from its matching component binding. */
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
