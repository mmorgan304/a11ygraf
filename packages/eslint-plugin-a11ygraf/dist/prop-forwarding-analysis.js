import { getJSXOpeningElements, } from "./component-analysis-utils.js";
/** Checks a JSX return expression against the component's prop bindings and target requirements. */
export function forwardsPropsInExpression(expression, props, bindings, boundaryCheck, targetRequirements) {
    if (isNullishExpression(expression))
        return "forwarded";
    if (expression.type === "ConditionalExpression") {
        const consequent = forwardsPropsInExpression(expression.consequent, props, bindings, boundaryCheck, targetRequirements);
        const alternate = forwardsPropsInExpression(expression.alternate, props, bindings, boundaryCheck, targetRequirements);
        if (consequent === "blocked" || alternate === "blocked")
            return "blocked";
        if (consequent === "unverified" || alternate === "unverified") {
            return "unverified";
        }
        return "forwarded";
    }
    const openings = getJSXOpeningElements(expression);
    const targets = props.length === 0
        ? openings
        : openings.filter((opening) => isIntrinsicElement(opening.name?.name));
    if (targets.length === 0) {
        return "unverified";
    }
    if (props.length === 0) {
        const hasComponentPropsSpread = (target) => target.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute" &&
            attribute.argument.type === "Identifier" &&
            (attribute.argument.name === bindings.restName ||
                attribute.argument.name === bindings.propsObjectName));
        if (targets.some((target) => isIntrinsicElement(target.name?.name) && hasComponentPropsSpread(target))) {
            return "forwarded";
        }
        return "blocked";
    }
    const propResults = props.map((propName) => {
        const targetResults = targets
            .filter((target) => isSuitableTarget(target, propName, targetRequirements))
            .map((target) => getTargetPropForwardingStatus(target, propName, bindings));
        if (targetResults.length === 0)
            return "blocked";
        if (targetResults.includes("forwarded"))
            return "forwarded";
        if (targetResults.includes("unverified"))
            return "unverified";
        return "blocked";
    });
    if (propResults.includes("blocked"))
        return "blocked";
    if (propResults.includes("unverified"))
        return "unverified";
    return "forwarded";
}
/** Checks whether a JSX target receives a requested prop from its matching component binding. */
function getTargetPropForwardingStatus(target, propName, bindings) {
    const expectedLocalName = bindings.explicitNames.get(propName);
    let status;
    for (const attribute of target.attributes) {
        if (attribute.type === "JSXSpreadAttribute") {
            if (attribute.argument.type === "Identifier" &&
                attribute.argument.name === bindings.propsObjectName) {
                status = "forwarded";
            }
            else if (attribute.argument.type === "Identifier" &&
                attribute.argument.name === bindings.restName) {
                if (!bindings.excludedFromRest.has(propName))
                    status = "forwarded";
            }
            else {
                status = "unverified";
            }
            continue;
        }
        const valueContainer = attribute.value;
        if (attribute.name?.name !== propName)
            continue;
        if (valueContainer?.type !== "JSXExpressionContainer" ||
            !valueContainer.expression) {
            status = "blocked";
            continue;
        }
        const value = valueContainer.expression;
        if (value.type === "Identifier") {
            status = value.name === expectedLocalName ? "forwarded" : "unverified";
            continue;
        }
        if (bindings.propsObjectName &&
            value.type === "MemberExpression" &&
            !value.computed &&
            value.object.type === "Identifier" &&
            value.object.name === bindings.propsObjectName &&
            value.property.type === "Identifier") {
            status = value.property.name === propName ? "forwarded" : "unverified";
            continue;
        }
        if (bindings.propsObjectName &&
            value.type === "MemberExpression" &&
            value.computed &&
            value.object.type === "Identifier" &&
            value.object.name === bindings.propsObjectName &&
            value.property.type === "Literal") {
            status = value.property.value === propName ? "forwarded" : "unverified";
            continue;
        }
        status = value.type === "Literal" ? "blocked" : "unverified";
    }
    return status || "blocked";
}
function isIntrinsicElement(name) {
    return Boolean(name && /^[a-z]/.test(name));
}
/** Applies any configured element or role constraints to a candidate forwarding target. */
function isSuitableTarget(opening, propName, targetRequirements) {
    const requirement = targetRequirements?.[propName];
    if (!requirement)
        return true;
    const elementMatches = requirement.elements?.includes(opening.name?.name || "");
    const roleAttribute = opening.attributes.find((attribute) => attribute.type === "JSXAttribute" &&
        attribute.name?.name === "role");
    const roleValue = roleAttribute?.value;
    const role = roleValue?.type === "Literal" && typeof roleValue.value === "string"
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
    if (hasElementRequirements)
        return Boolean(elementMatches);
    if (hasRoleRequirements)
        return Boolean(roleMatches);
    return true;
}
/** Recognizes null and undefined render branches, which do not render a target to forward to. */
function isNullishExpression(node) {
    return ((node.type === "Literal" && node.value === null) ||
        (node.type === "Identifier" && node.name === "undefined"));
}
/** Finds component return statements while excluding returns inside nested functions. */
