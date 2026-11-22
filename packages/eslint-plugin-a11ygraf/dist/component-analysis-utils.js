import { getStaticPropertyName } from "./jsx-props.js";
/** Maps a props parameter to its object, rest, and explicitly destructured local bindings. */
export function getComponentPropBindings(parameter) {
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
/** Adds direct destructuring aliases of the component's props object or rest binding. */
export function addLocalPropBindings(body, bindings) {
    if (body.type !== "BlockStatement")
        return;
    for (const statement of body.body) {
        if (statement.type !== "VariableDeclaration")
            continue;
        for (const declaration of statement.declarations) {
            if (declaration.id.type !== "ObjectPattern" ||
                declaration.init?.type !== "Identifier" ||
                (declaration.init.name !== bindings.propsObjectName &&
                    declaration.init.name !== bindings.restName))
                continue;
            const derived = getComponentPropBindings(declaration.id);
            if (!derived)
                continue;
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
export function walkASTNodes(root, visit) {
    if (!root || typeof root !== "object")
        return;
    const node = root;
    if (typeof node.type !== "string" ||
        node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression") {
        return;
    }
    if (visit(node) === false)
        return;
    for (const [key, child] of Object.entries(node)) {
        if (["parent", "loc", "range", "leadingComments", "trailingComments"].includes(key)) {
            continue;
        }
        const descendants = Array.isArray(child) ? child : [child];
        for (const descendant of descendants) {
            if (descendant &&
                typeof descendant === "object" &&
                "type" in descendant) {
                walkASTNodes(descendant, visit);
            }
        }
    }
}
export function getStaticJSXAttributeString(openingElement, name) {
    const attribute = openingElement.attributes.find((item) => item.type === "JSXAttribute" && item.name?.name === name);
    const value = attribute?.value;
    if (value?.type === "Literal" && typeof value.value === "string") {
        return value.value;
    }
    if (value?.type === "JSXExpressionContainer" &&
        value.expression?.type === "Literal" &&
        typeof value.expression.value === "string") {
        return value.expression.value;
    }
    return undefined;
}
export function getJSXOpeningElements(node) {
    const openings = [];
    walkASTNodes(node, (current) => {
        if (current.type !== "JSXOpeningElement")
            return;
        openings.push(current);
        return false;
    });
    return openings;
}
export function getComponentReturnStatements(body) {
    const returns = [];
    if (body.type === "BlockStatement") {
        walkASTNodes(body, (node) => {
            if (node.type !== "ReturnStatement")
                return;
            returns.push(node);
            return false;
        });
    }
    else {
        returns.push({
            type: "ReturnStatement",
            argument: body,
        });
    }
    return returns;
}
/** Extracts a supported function node from a declaration, variable, or wrapper call (e.g. forwardRef/memo). */
export function getFunctionNode(defNode) {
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
