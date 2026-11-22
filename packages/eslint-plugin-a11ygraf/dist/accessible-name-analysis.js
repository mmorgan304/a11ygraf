import { getComponentPropBindings, getComponentReturnStatements, getStaticJSXAttributeString, walkASTNodes, } from "./component-analysis-utils.js";
const nameBoundaryTargets = {
    discernibleButtonName: {
        elements: ["button"],
        roles: ["button"],
        attributes: ["aria-label", "aria-labelledby", "title"],
        textChildren: true,
    },
    imageAltPassthrough: {
        elements: ["img"],
        roles: ["img"],
        attributes: ["alt", "aria-label", "aria-labelledby"],
    },
    linkNamePassthrough: {
        elements: ["a"],
        components: ["Link"],
        roles: ["link"],
        attributes: ["aria-label", "aria-labelledby", "title"],
        textChildren: true,
    },
    controlLabelPassthrough: {
        elements: ["input", "select", "textarea"],
        components: ["Input", "Switch"],
        roles: [
            "checkbox",
            "combobox",
            "listbox",
            "option",
            "radio",
            "searchbox",
            "slider",
            "spinbutton",
            "switch",
            "textbox",
        ],
        attributes: ["aria-label", "aria-labelledby", "title"],
    },
    dialogNamePassthrough: {
        elements: ["dialog"],
        components: ["DialogContent"],
        roles: ["alertdialog", "dialog"],
        attributes: ["aria-label", "aria-labelledby", "title"],
    },
    iframeTitlePassthrough: {
        elements: ["iframe"],
        attributes: ["title"],
    },
};
export function isNameBoundaryCheck(boundaryCheck) {
    return Boolean(boundaryCheck && boundaryCheck in nameBoundaryTargets);
}
/** Checks whether a custom component forwards a supplied name to its native target. */
export function checkAccessibleNameWrapper(fnNode, matchedProps, boundaryCheck) {
    const requirements = nameBoundaryTargets[boundaryCheck];
    if (!requirements) {
        return {
            status: "unverified",
            reason: `unsupported name boundary check "${String(boundaryCheck)}"`,
        };
    }
    const bindings = fnNode.params && fnNode.params.length > 0
        ? getComponentPropBindings(fnNode.params[0]) ?? undefined
        : undefined;
    const returnStatements = getComponentReturnStatements(fnNode.body);
    if (returnStatements.length === 0) {
        return {
            status: "unverified",
            reason: "component has no return expression to inspect",
        };
    }
    let foundTarget = false;
    let sawUnverified = false;
    for (const ret of returnStatements) {
        if (!ret.argument)
            continue;
        const targets = getAccessibleNameTargets(ret.argument, requirements);
        if (targets.length === 0) {
            sawUnverified = true;
            continue;
        }
        foundTarget = true;
        for (const target of targets) {
            const result = boundaryCheck === "controlLabelPassthrough" &&
                bindings &&
                hasAssociatedControlLabel(ret.argument, target, bindings, matchedProps)
                ? "valid"
                : hasAccessibleName(target, bindings, matchedProps, requirements);
            if (result === "missing") {
                return {
                    status: "blocked",
                    reason: "rendered target does not forward the supplied name",
                };
            }
            if (result === "unverified")
                sawUnverified = true;
        }
    }
    if (sawUnverified) {
        return {
            status: "unverified",
            reason: "accessible name could not be statically verified",
        };
    }
    if (foundTarget)
        return { status: "forwarded" };
    return {
        status: "unverified",
        reason: "component does not render a supported naming target",
    };
}
function getAccessibleNameTargets(node, requirements) {
    const targets = [];
    walkASTNodes(node, (current) => {
        if (current.type !== "JSXElement")
            return;
        const element = current;
        const tagName = element.openingElement.name?.name;
        const role = getStaticJSXAttributeString(element.openingElement, "role");
        if (requirements.elements.includes(tagName || "") ||
            requirements.components?.includes(tagName || "") ||
            (role !== undefined && requirements.roles?.includes(role))) {
            targets.push(element);
        }
    });
    return targets;
}
function hasAccessibleName(jsxElement, bindings, callerSuppliedProps, requirements) {
    const { openingElement, children } = jsxElement;
    let sawUnverified = false;
    for (const attr of openingElement.attributes) {
        if (attr.type === "JSXSpreadAttribute") {
            if (bindings &&
                attr.argument.type === "Identifier" &&
                (attr.argument.name === bindings.restName ||
                    attr.argument.name === bindings.propsObjectName)) {
                if (callerSuppliedProps.some((prop) => requirements.attributes.includes(prop) &&
                    !bindings.excludedFromRest.has(prop))) {
                    return "valid";
                }
            }
            else {
                sawUnverified = true;
            }
            continue;
        }
        if (attr.type !== "JSXAttribute")
            continue;
        const name = attr.name?.name;
        if (!name || !requirements.attributes.includes(name))
            continue;
        const value = attr.value;
        if (value?.type === "Literal" &&
            typeof value.value === "string" &&
            value.value.trim()) {
            return "valid";
        }
        const expression = value?.type === "JSXExpressionContainer"
            ? value.expression
            : undefined;
        if (expression && bindings) {
            const propName = getComponentPropName(expression, bindings);
            if (propName && callerSuppliedProps.includes(propName))
                return "valid";
            if (propName)
                continue;
            if (expressionReferencesSuppliedProp(expression, bindings, callerSuppliedProps)) {
                return "valid";
            }
        }
        if (expression)
            sawUnverified = true;
    }
    if (requirements.textChildren) {
        const childStatus = checkTextChildren(children, bindings, callerSuppliedProps);
        if (childStatus === "valid")
            return "valid";
        if (childStatus === "unverified")
            sawUnverified = true;
    }
    return sawUnverified ? "unverified" : "missing";
}
function checkTextChildren(children, bindings, callerSuppliedProps) {
    let sawUnverified = false;
    for (const child of children) {
        if (child.type === "JSXText" && child.value?.trim())
            return "valid";
        if (child.type === "JSXExpressionContainer") {
            const expression = child.expression;
            if (expression?.type === "Literal") {
                if ((typeof expression.value === "string" && expression.value.trim()) ||
                    typeof expression.value === "number") {
                    return "valid";
                }
                continue;
            }
            if (expression && bindings) {
                const propName = getComponentPropName(expression, bindings);
                if (propName && callerSuppliedProps.includes(propName))
                    return "valid";
                if (propName)
                    continue;
                if (expressionReferencesSuppliedProp(expression, bindings, callerSuppliedProps)) {
                    return "valid";
                }
            }
            if (expression && expression.type !== "JSXEmptyExpression") {
                sawUnverified = true;
            }
        }
        else if (child.type === "JSXElement") {
            const nested = checkTextChildren(child.children || [], bindings, callerSuppliedProps);
            if (nested === "valid")
                return nested;
            if (nested === "unverified")
                sawUnverified = true;
        }
    }
    return sawUnverified ? "unverified" : "missing";
}
function getComponentPropName(expression, bindings) {
    if (expression.type === "Identifier") {
        return [...bindings.explicitNames].find(([, localName]) => localName === expression.name)?.[0];
    }
    if (expression.type === "MemberExpression" &&
        expression.object?.type === "Identifier" &&
        expression.object.name === bindings.propsObjectName) {
        if (!expression.computed && expression.property?.type === "Identifier") {
            return expression.property.name;
        }
        if (expression.computed &&
            expression.property?.type === "Literal" &&
            typeof expression.property.value === "string") {
            return expression.property.value;
        }
    }
    return undefined;
}
function hasAssociatedControlLabel(root, control, bindings, callerSuppliedProps) {
    if (!["input", "select", "textarea"].includes(control.openingElement.name?.name || "")) {
        return false;
    }
    let associated = false;
    walkASTNodes(root, (current) => {
        if (current.type !== "JSXElement")
            return;
        const label = current;
        if (label.openingElement.name?.name !== "label")
            return;
        if (!hasSuppliedPropReference(label, bindings, callerSuppliedProps))
            return;
        if (containsASTNode(label, control)) {
            associated = true;
            return false;
        }
        const labelFor = getStaticOrIdentifierAttribute(label.openingElement, "htmlFor");
        const controlId = getStaticOrIdentifierAttribute(control.openingElement, "id");
        if (labelFor && labelFor === controlId)
            associated = true;
    });
    return associated;
}
function hasSuppliedPropReference(node, bindings, callerSuppliedProps) {
    let found = false;
    walkASTNodes(node, (current) => {
        if (current.type !== "JSXExpressionContainer")
            return;
        const expression = current.expression;
        if (!expression || !bindings)
            return;
        if (callerSuppliedProps.includes(getComponentPropName(expression, bindings) || "")) {
            found = true;
            return false;
        }
    });
    return found;
}
function expressionReferencesSuppliedProp(expression, bindings, callerSuppliedProps) {
    let found = false;
    walkASTNodes(expression, (current) => {
        if (current.type !== "Identifier" && current.type !== "MemberExpression") {
            return;
        }
        const propName = getComponentPropName(current, bindings);
        if (propName && callerSuppliedProps.includes(propName)) {
            found = true;
            return false;
        }
    });
    return found;
}
function containsASTNode(root, target) {
    let found = false;
    walkASTNodes(root, (current) => {
        if (current === target) {
            found = true;
            return false;
        }
    });
    return found;
}
function getStaticOrIdentifierAttribute(openingElement, name) {
    const attribute = openingElement.attributes.find((item) => item.type === "JSXAttribute" && item.name?.name === name);
    const value = attribute?.value;
    if (value?.type === "Literal" && typeof value.value === "string") {
        return value.value;
    }
    if (value?.type === "JSXExpressionContainer" &&
        value.expression?.type === "Identifier") {
        return value.expression.name;
    }
    return undefined;
}
