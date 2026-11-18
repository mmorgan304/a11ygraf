export function getCurrentScope(context, node) {
    const sourceCode = context.sourceCode || context.getSourceCode?.();
    return (typeof context.getScope === "function"
        ? context.getScope()
        : sourceCode?.getScope(node));
}
export function getTriggeredProps(attributes, triggerAttributes, scope, excludeAttributes = []) {
    const names = new Set();
    let hasUnknownSpread = false;
    for (const attribute of attributes) {
        if (attribute.type === "JSXAttribute") {
            const name = attribute.name?.name;
            if (name &&
                matchesTrigger(name, triggerAttributes) &&
                !matchesTrigger(name, excludeAttributes)) {
                names.add(name);
            }
            continue;
        }
        const spread = getStaticSpreadProperties(attribute.argument, scope, new Set());
        spread.names.forEach((name) => {
            if (matchesTrigger(name, triggerAttributes) &&
                !matchesTrigger(name, excludeAttributes)) {
                names.add(name);
            }
        });
        hasUnknownSpread ||= spread.unknown;
    }
    return { matchedProps: [...names], hasUnknownSpread };
}
function matchesTrigger(name, patterns) {
    return patterns.some((pattern) => pattern.endsWith("*")
        ? name.startsWith(pattern.slice(0, -1))
        : name === pattern);
}
function getStaticSpreadProperties(expression, scope, visited) {
    if (expression.type === "ObjectExpression") {
        const names = new Set();
        let unknown = false;
        for (const property of expression.properties) {
            if (property.type === "SpreadElement") {
                const spread = getStaticSpreadProperties(property.argument, scope, visited);
                spread.names.forEach((name) => names.add(name));
                unknown ||= spread.unknown;
            }
            else {
                const name = getStaticPropertyName(property.key);
                if (name)
                    names.add(name);
                else
                    unknown = true;
            }
        }
        return { names, unknown };
    }
    if (expression.type !== "Identifier" || visited.has(expression.name)) {
        return { names: new Set(), unknown: true };
    }
    const variable = findScopeVariable(scope, expression.name);
    if (!variable)
        return { names: new Set(), unknown: true };
    const nextVisited = new Set(visited);
    nextVisited.add(expression.name);
    const definitions = variable.defs || [];
    if (definitions.length !== 1)
        return { names: new Set(), unknown: true };
    const definition = definitions[0].node;
    if (definition.type === "VariableDeclarator" && definition.init) {
        return getStaticSpreadProperties(definition.init, scope, nextVisited);
    }
    return { names: new Set(), unknown: true };
}
function findScopeVariable(scope, name) {
    let current = scope;
    while (current) {
        const variable = current.variables?.find((candidate) => candidate.name === name);
        if (variable)
            return variable;
        current = current.upper;
    }
    return undefined;
}
export function getStaticPropertyName(key) {
    if (key.type === "Identifier")
        return key.name;
    if (key.type === "Literal" && typeof key.value === "string") {
        return key.value;
    }
    return undefined;
}
