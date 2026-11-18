import { clearImportedComponentCache, loadImportedComponent, } from "./imported-component.js";
import { getCurrentScope, getStaticPropertyName, } from "./jsx-props.js";
export function evaluateBoundaryPassthrough(context, node, tagName, matchedProps, evaluation) {
    const currentFilePath = context.filename || context.getFilename?.();
    let currentScope = getCurrentScope(context, node);
    let variable;
    while (currentScope) {
        if (currentScope.variables) {
            variable = currentScope.variables.find((v) => v.name === tagName);
            if (variable)
                break;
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
    const defNode = variable.defs[0].node;
    if (defNode.type === "ImportSpecifier" || defNode.type === "ImportDefaultSpecifier") {
        const importSource = defNode.parent?.source?.value;
        if (importSource && typeof importSource === "string") {
            const importedName = defNode.type === "ImportSpecifier" && defNode.imported?.name
                ? defNode.imported.name
                : tagName;
            return resolveAndEvaluateImportedComponent(currentFilePath, importSource, importedName, matchedProps, evaluation);
        }
        return {
            status: "unverified",
            definitionFilePath: currentFilePath,
            reason: "import source could not be read from the component import",
        };
    }
    return {
        ...checkComponentPassthrough(defNode, matchedProps, evaluation),
        definitionFilePath: currentFilePath,
    };
}
export function resolveAndEvaluateImportedComponent(currentFilePath, importSource, exportedName, matchedProps, evaluation = {
    boundaryCheck: "restSpreadOrForwardRef",
}) {
    const imported = loadImportedComponent(currentFilePath, importSource, exportedName);
    if ("reason" in imported) {
        return {
            status: "unverified",
            definitionFilePath: imported.filePath,
            reason: imported.reason,
        };
    }
    return {
        ...checkComponentPassthrough(imported.node, matchedProps, evaluation),
        definitionFilePath: imported.filePath,
    };
}
export { clearImportedComponentCache };
export function checkComponentPassthrough(defNode, matchedProps, evaluation = {
    boundaryCheck: "restSpreadOrForwardRef",
}) {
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
    if (boundaryCheck !== "restSpreadOrForwardRef" &&
        boundaryCheck !== "explicitPropBinding") {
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
    const propsToCheck = evaluation?.requiredTargetProps?.filter((prop) => matchedProps.includes(prop)) || matchedProps;
    const returnStatements = getComponentReturnStatements(fnNode.body);
    if (returnStatements.length === 0) {
        return {
            status: "unverified",
            reason: "component has no return expression to inspect",
        };
    }
    const returnResults = returnStatements.map((ret) => !ret.argument
        ? "forwarded"
        : forwardsPropsInExpression(ret.argument, propsToCheck, bindings, boundaryCheck, evaluation?.targetRequirements));
    if (returnResults.includes("blocked"))
        return { status: "blocked" };
    if (returnResults.includes("unverified")) {
        return {
            status: "unverified",
            reason: "returned JSX has no supported intrinsic target to verify",
        };
    }
    return { status: "forwarded" };
}
function getComponentPropBindings(parameter) {
    if (parameter.type === "Identifier") {
        return {
            propsObjectName: parameter.name,
            explicitNames: new Map(),
            excludedFromRest: new Set(),
        };
    }
    if (parameter.type !== "ObjectPattern")
        return null;
    const explicitNames = new Map();
    const excludedFromRest = new Set();
    let restName;
    for (const property of parameter.properties) {
        if (property.type === "RestElement") {
            if (property.argument.type !== "Identifier")
                return null;
            restName = property.argument.name;
            continue;
        }
        if (property.type !== "Property")
            continue;
        const propName = getStaticPropertyName(property.key);
        if (!propName)
            continue;
        excludedFromRest.add(propName);
        const value = property.value.type === "AssignmentPattern"
            ? property.value.left
            : property.value;
        if (value.type === "Identifier") {
            explicitNames.set(propName, value.name);
        }
    }
    return { restName, explicitNames, excludedFromRest };
}
function forwardsPropsInExpression(expression, props, bindings, boundaryCheck, targetRequirements) {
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
    const intrinsicTargets = openings.filter((opening) => isIntrinsicElement(opening.name?.name));
    if (intrinsicTargets.length === 0) {
        return "unverified";
    }
    if (props.length === 0) {
        return intrinsicTargets.some((target) => target.attributes.some((attribute) => attribute.type === "JSXSpreadAttribute" &&
            attribute.argument.type === "Identifier" &&
            (attribute.argument.name === bindings.restName ||
                attribute.argument.name === bindings.propsObjectName)))
            ? "forwarded"
            : "blocked";
    }
    const propResults = props.map((propName) => {
        const targetResults = intrinsicTargets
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
function getJSXOpeningElements(node) {
    const openings = [];
    const walk = (current) => {
        if (!current)
            return;
        if (current.type === "JSXOpeningElement") {
            openings.push(current);
            return;
        }
        if (current.type === "FunctionDeclaration" ||
            current.type === "FunctionExpression" ||
            current.type === "ArrowFunctionExpression") {
            return;
        }
        for (const key of Object.keys(current)) {
            if (["parent", "loc", "range", "leadingComments", "trailingComments"].includes(key))
                continue;
            const child = current[key];
            if (Array.isArray(child)) {
                child.forEach((item) => {
                    if (item && typeof item.type === "string")
                        walk(item);
                });
            }
            else if (child && typeof child.type === "string") {
                walk(child);
            }
        }
    };
    walk(node);
    return openings;
}
function isIntrinsicElement(name) {
    return Boolean(name && /^[a-z]/.test(name));
}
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
function isNullishExpression(node) {
    return ((node.type === "Literal" && node.value === null) ||
        (node.type === "Identifier" && node.name === "undefined"));
}
function getComponentReturnStatements(body) {
    const returns = [];
    function walk(node) {
        if (!node)
            return;
        if (node.type === "ReturnStatement") {
            returns.push(node);
            return;
        }
        // Do NOT enter nested function bodies (callbacks, event handlers, etc.)
        if (node.type === "FunctionDeclaration" ||
            node.type === "FunctionExpression" ||
            node.type === "ArrowFunctionExpression") {
            return;
        }
        for (const key of Object.keys(node)) {
            if (key === "parent" || key === "loc" || key === "range" || key === "leadingComments" || key === "trailingComments")
                continue;
            const child = node[key];
            if (Array.isArray(child)) {
                for (const item of child) {
                    if (item && typeof item === "object" && typeof item.type === "string") {
                        walk(item);
                    }
                }
            }
            else if (child && typeof child === "object" && typeof child.type === "string") {
                walk(child);
            }
        }
    }
    if (body.type === "BlockStatement") {
        walk(body);
    }
    else {
        returns.push({
            type: "ReturnStatement",
            argument: body,
        });
    }
    return returns;
}
function getFunctionNode(defNode) {
    if (!defNode)
        return null;
    if (defNode.type === "FunctionDeclaration" ||
        defNode.type === "FunctionExpression" ||
        defNode.type === "ArrowFunctionExpression") {
        return defNode;
    }
    if (defNode.type === "VariableDeclarator" && defNode.init) {
        const init = defNode.init;
        if (init.type === "ArrowFunctionExpression" ||
            init.type === "FunctionExpression") {
            return init;
        }
        if (init.type === "CallExpression" && init.arguments.length > 0) {
            const firstArg = init.arguments[0];
            if (firstArg.type === "ArrowFunctionExpression" ||
                firstArg.type === "FunctionExpression") {
                return firstArg;
            }
        }
    }
    return null;
}
