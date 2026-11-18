import * as path from "node:path";
import defaultRulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { recordNode, recordEdge } from "./graph-exporter.js";
import { loadWorkspaceRules, validateRulesConfig, } from "./barrier-rule-config.js";
import { checkComponentPassthrough, evaluateBoundaryPassthrough, } from "./boundary-analysis.js";
import { getCurrentScope, getTriggeredProps, } from "./jsx-props.js";
// --- Main ESLint RuleModule ---
export function createBarrierRule(ruleSpecs) {
    const defaultRuleSpecs = typeof ruleSpecs === "function" ? [] : ruleSpecs;
    return {
        meta: {
            type: "problem",
            messages: Object.fromEntries(defaultRuleSpecs.map((item) => [item.id, item.message])),
        },
        create(context) {
            const activeRuleSpecs = typeof ruleSpecs === "function"
                ? ruleSpecs(context.filename)
                : ruleSpecs;
            const compiledRuleSpecs = activeRuleSpecs.map((ruleSpec) => ({
                ruleSpec,
                componentPattern: new RegExp(ruleSpec.match.componentPattern),
            }));
            const currentFilePath = context.filename;
            const safeCurrentFilePath = currentFilePath ||
                context.filename ||
                (typeof context.getFilename === "function"
                    ? context.getFilename()
                    : "") ||
                "UnknownFile.tsx";
            function auditComponentDefinition(fnNode) {
                const parent = fnNode.parent;
                let componentName;
                if (fnNode.type === "FunctionDeclaration" && fnNode.id?.name) {
                    componentName = fnNode.id.name;
                }
                else if (parent && parent.type === "VariableDeclarator" && parent.id?.type === "Identifier") {
                    componentName = parent.id.name;
                }
                if (!componentName)
                    return;
                const firstParam = fnNode.params?.[0];
                if (!firstParam || firstParam.type !== "ObjectPattern")
                    return;
                const restProp = firstParam.properties?.find((p) => p.type === "RestElement");
                if (!restProp)
                    return;
                for (const { ruleSpec, componentPattern } of compiledRuleSpecs) {
                    if (ruleSpec.evaluation?.definitionCheck !== "restPropsPassthrough" ||
                        !componentPattern.test(componentName)) {
                        continue;
                    }
                    const evaluation = checkComponentPassthrough(fnNode, [], ruleSpec.evaluation);
                    if (evaluation.status === "unverified")
                        continue;
                    const componentId = `${safeCurrentFilePath}::${componentName}`;
                    const defFileName = path.basename(safeCurrentFilePath);
                    recordNode({
                        id: componentId,
                        label: `${componentName} (${defFileName})`,
                        type: "component",
                        filePath: safeCurrentFilePath,
                        status: evaluation.status === "forwarded" ? "pass" : "violation",
                        failureReason: evaluation.status === "blocked"
                            ? `${ruleSpec.id}: rest props dropped in render branch`
                            : undefined,
                    });
                    if (evaluation.status === "blocked") {
                        context.report({
                            node: fnNode,
                            message: formatRuleMessage(ruleSpec.message, {
                                tagName: componentName,
                                matchedProps: "rest props (...props)",
                            }),
                        });
                    }
                }
            }
            return {
                // 1. Direct Component Definition Audit (Fires when linting component files directly)
                FunctionDeclaration(node) {
                    auditComponentDefinition(node);
                },
                FunctionExpression(node) {
                    auditComponentDefinition(node);
                },
                ArrowFunctionExpression(node) {
                    auditComponentDefinition(node);
                },
                // 2. Call-site & Boundary Traversal Auditor
                JSXOpeningElement(node) {
                    const jsxNode = node;
                    const tagName = jsxNode.name?.name;
                    if (!tagName)
                        return;
                    for (const { ruleSpec, componentPattern } of compiledRuleSpecs) {
                        if (!componentPattern.test(tagName))
                            continue;
                        const currentScope = getCurrentScope(context, node);
                        const triggeredProps = getTriggeredProps(jsxNode.attributes, ruleSpec.match.triggerAttributes, currentScope, ruleSpec.match.excludeAttributes);
                        const matchedProps = triggeredProps.matchedProps;
                        if (matchedProps.length === 0 && !triggeredProps.hasUnknownSpread)
                            continue;
                        let evaluation = evaluateBoundaryPassthrough(context, node, tagName, matchedProps, ruleSpec.evaluation);
                        if (triggeredProps.hasUnknownSpread &&
                            matchedProps.length === 0) {
                            evaluation = {
                                ...evaluation,
                                status: "unverified",
                                reason: "spread props may contain accessibility attributes",
                            };
                        }
                        const reportedProps = matchedProps.length > 0
                            ? matchedProps
                            : ["unknown accessibility props"];
                        const safeDefFilePath = evaluation.definitionFilePath || safeCurrentFilePath;
                        const callerId = `${safeCurrentFilePath}::Caller`;
                        const componentId = `${safeDefFilePath}::${tagName}`;
                        const defFileName = path.basename(safeDefFilePath || "");
                        recordNode({
                            id: callerId,
                            label: path.basename(safeCurrentFilePath || ""),
                            type: "page",
                            filePath: safeCurrentFilePath,
                            status: "neutral",
                        });
                        recordNode({
                            id: componentId,
                            label: `${tagName} (${defFileName})`,
                            type: "component",
                            filePath: safeDefFilePath,
                            status: evaluation.status === "forwarded"
                                ? "pass"
                                : evaluation.status === "blocked"
                                    ? "violation"
                                    : "unverified",
                            failureReason: evaluation.status === "blocked"
                                ? `${ruleSpec.name}: missing passthrough for [${matchedProps.join(", ")}]`
                                : evaluation.status === "unverified"
                                    ? `${ruleSpec.name}: ${evaluation.reason || "boundary could not be analyzed"}`
                                    : undefined,
                        });
                        recordEdge({
                            id: `e-${callerId}-${componentId}-${ruleSpec.id}-${node.loc?.start.line}-${node.loc?.start.column}`,
                            source: callerId,
                            target: componentId,
                            passedAttributes: reportedProps,
                            passthroughStatus: evaluation.status === "forwarded"
                                ? "forwarded"
                                : evaluation.status === "blocked"
                                    ? "swallowed"
                                    : "unverified",
                            line: node.loc?.start.line,
                            column: node.loc?.start.column,
                        });
                        if (evaluation.status === "blocked") {
                            context.report({
                                node,
                                message: formatRuleMessage(ruleSpec.message, {
                                    tagName,
                                    matchedProps: reportedProps.join(", "),
                                }),
                            });
                        }
                    }
                },
            };
        },
    };
}
const packagedRuleSpecs = validateRulesConfig(defaultRulesConfig).rules;
const rule = createBarrierRule((filename) => loadWorkspaceRules(filename, packagedRuleSpecs));
function formatRuleMessage(template, values) {
    return template
        .replaceAll("{{tagName}}", values.tagName)
        .replaceAll("{{matchedProps}}", values.matchedProps);
}
export { validateRulesConfig } from "./barrier-rule-config.js";
export { clearImportedComponentCache, checkComponentPassthrough, resolveAndEvaluateImportedComponent, } from "./boundary-analysis.js";
export { getTriggeredProps } from "./jsx-props.js";
export default rule;
