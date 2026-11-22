import * as path from "node:path";
import defaultRulesConfig from "./a11y-barrier-rules.json" with { type: "json" };
import { recordNode, recordEdge } from "./graph-exporter.js";
import { loadWorkspaceRules, validateRulesConfig, } from "./barrier-rule-config.js";
import { checkComponentPassthrough, evaluateBoundaryPassthrough, } from "./boundary-analysis.js";
import { getComponentPropBindings, walkASTNodes, } from "./component-analysis-utils.js";
import { getCurrentScope, getTriggeredProps, } from "./jsx-props.js";
const pendingReportsBySourceCode = new WeakMap();
// --- Main ESLint RuleModule ---
/** Creates an ESLint rule that audits component prop boundaries and records graph results. */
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
            const sourceCode = context.sourceCode;
            let pendingReports = pendingReportsBySourceCode.get(sourceCode);
            if (!pendingReports) {
                pendingReports = { reports: [], validatedNameProps: [], flushed: false };
                pendingReportsBySourceCode.set(sourceCode, pendingReports);
            }
            const reportQueue = pendingReports;
            const safeCurrentFilePath = currentFilePath ||
                context.filename ||
                (typeof context.getFilename === "function"
                    ? context.getFilename()
                    : "") ||
                "UnknownFile.tsx";
            /** Checks a component's own rest-prop forwarding when its definition is linted. */
            function auditComponentDefinition(fnNode) {
                const parent = fnNode.parent;
                let componentName;
                let componentNameNode;
                if (fnNode.type === "FunctionDeclaration" && fnNode.id?.name) {
                    componentName = fnNode.id.name;
                    componentNameNode = fnNode.id;
                }
                else if (parent && parent.type === "VariableDeclarator" && parent.id?.type === "Identifier") {
                    componentName = parent.id.name;
                    componentNameNode = parent.id;
                }
                if (!componentName)
                    return;
                const firstParam = fnNode.params?.[0];
                if (!firstParam || firstParam.type !== "ObjectPattern")
                    return;
                const bindings = getComponentPropBindings(firstParam);
                if (!bindings)
                    return;
                const hasClosedPropsType = hasLocallyClosedPropsType(firstParam, sourceCode.ast);
                const restProp = firstParam.properties?.find((p) => p.type === "RestElement");
                for (const { ruleSpec, componentPattern } of compiledRuleSpecs) {
                    const boundaryCheck = ruleSpec.evaluation?.boundaryCheck;
                    if (!isNameBoundaryCheck(boundaryCheck) ||
                        !componentPattern.test(componentName)) {
                        continue;
                    }
                    const explicitProps = ruleSpec.match.triggerAttributes.filter((prop) => bindings.explicitNames.has(prop));
                    const restProps = bindings.restName && !hasClosedPropsType
                        ? ruleSpec.match.triggerAttributes.filter((prop) => prop !== "children" &&
                            !bindings.excludedFromRest.has(prop))
                        : [];
                    const matchedProps = [...new Set([...explicitProps, ...restProps])];
                    if (matchedProps.length === 0)
                        continue;
                    const evaluation = checkComponentPassthrough(fnNode, matchedProps, ruleSpec.evaluation);
                    const definitionNode = fnNode;
                    if (evaluation.status === "forwarded") {
                        reportQueue.validatedNameProps.push({
                            node: definitionNode,
                            props: matchedProps,
                        });
                        recordNode({
                            id: `${safeCurrentFilePath}::${componentName}`,
                            label: `${componentName} (${path.basename(safeCurrentFilePath)})`,
                            type: "component",
                            filePath: safeCurrentFilePath,
                            status: "pass",
                        });
                        continue;
                    }
                    if (evaluation.status !== "blocked")
                        continue;
                    reportQueue.reports.push({
                        context,
                        node: definitionNode,
                        reportNode: componentNameNode,
                        ruleSpec,
                        tagName: componentName,
                        matchedProps,
                        definition: true,
                    });
                    recordNode({
                        id: `${safeCurrentFilePath}::${componentName}`,
                        label: `${componentName} (${path.basename(safeCurrentFilePath)})`,
                        type: "component",
                        filePath: safeCurrentFilePath,
                        status: "violation",
                        failureReason: `${ruleSpec.id}: missing accessible name`,
                    });
                }
                if (!restProp || hasClosedPropsType)
                    return;
                for (const { ruleSpec, componentPattern } of compiledRuleSpecs) {
                    if (!ruleSpec.evaluation?.definitionCheck ||
                        !componentPattern.test(componentName)) {
                        continue;
                    }
                    const evaluation = checkComponentPassthrough(fnNode, [], ruleSpec.evaluation);
                    const componentId = `${safeCurrentFilePath}::${componentName}`;
                    const defFileName = path.basename(safeCurrentFilePath);
                    if (ruleSpec.evaluation.definitionCheck === "restPropsReview") {
                        recordNode({
                            id: componentId,
                            label: `${componentName} (${defFileName})`,
                            type: "component",
                            filePath: safeCurrentFilePath,
                            status: evaluation.status === "forwarded" ? "pass" : "unverified",
                            failureReason: evaluation.status === "forwarded"
                                ? undefined
                                : `Static analysis could not confirm that rest props reach a verified native target${evaluation.reason ? `: ${evaluation.reason}` : ""}. No concrete caller-side failure was reported; verify that accessibility attributes reach the intended rendered element with runtime accessibility testing.`,
                        });
                        continue;
                    }
                    if (evaluation.status === "unverified")
                        continue;
                    recordNode({
                        id: componentId,
                        label: `${componentName} (${defFileName})`,
                        type: "component",
                        filePath: safeCurrentFilePath,
                        status: evaluation.status === "forwarded" ? "pass" : "violation",
                        failureReason: evaluation.status === "blocked"
                            ? `${ruleSpec.id}: rest props do not reach a verified native target`
                            : undefined,
                    });
                    if (evaluation.status === "blocked") {
                        reportQueue.reports.push({
                            context,
                            node: fnNode,
                            reportNode: componentNameNode,
                            ruleSpec,
                            tagName: componentName,
                            matchedProps: ["rest props (...props)"],
                            definition: true,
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
                /** Evaluates matching JSX usages and reports props that stop at a component boundary. */
                JSXOpeningElement(node) {
                    const jsxNode = node;
                    const tagName = jsxNode.name?.name;
                    if (!tagName)
                        return;
                    const currentScope = getCurrentScope(context, node);
                    for (const { ruleSpec, componentPattern } of compiledRuleSpecs) {
                        const boundaryCheck = ruleSpec.evaluation?.boundaryCheck;
                        const isNameCheck = isNameBoundaryCheck(boundaryCheck);
                        if (!componentPattern.test(tagName))
                            continue;
                        const triggeredProps = getTriggeredProps(jsxNode.attributes, ruleSpec.match.triggerAttributes, currentScope, ruleSpec.match.excludeAttributes);
                        const matchedProps = triggeredProps.matchedProps.filter((prop) => {
                            if (!isNameCheck)
                                return true;
                            const value = getStaticJSXAttribute(jsxNode, prop);
                            return value === undefined || value.trim().length > 0;
                        });
                        if ((boundaryCheck === "discernibleButtonName" ||
                            boundaryCheck === "linkNamePassthrough") &&
                            hasJSXChildContent(node)) {
                            matchedProps.push("children");
                        }
                        if (matchedProps.length === 0 &&
                            !triggeredProps.hasUnknownSpread) {
                            continue;
                        }
                        let evaluation = evaluateBoundaryPassthrough(context, node, tagName, matchedProps, ruleSpec.evaluation);
                        if (triggeredProps.hasUnknownSpread &&
                            matchedProps.length === 0) {
                            evaluation = {
                                ...evaluation,
                                status: "unverified",
                                reason: "spread props may contain accessibility attributes",
                            };
                        }
                        if (isNameCheck && evaluation.status === "forwarded") {
                            reportQueue.validatedNameProps.push({
                                node,
                                props: matchedProps,
                            });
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
                                    ? `Needs testing: ${ruleSpec.name}: ${evaluation.reason || "boundary could not be analyzed"}. Additional runtime accessibility testing is recommended.`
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
                            trace: evaluation.trace,
                        });
                        if (evaluation.status === "blocked") {
                            reportQueue.reports.push({
                                context,
                                node,
                                ruleSpec,
                                tagName,
                                matchedProps: reportedProps,
                            });
                        }
                    }
                },
                "Program:exit"() {
                    flushPendingReports(reportQueue);
                    pendingReportsBySourceCode.delete(sourceCode);
                },
            };
        },
    };
}
const packagedRuleSpecs = validateRulesConfig(defaultRulesConfig).rules;
const rule = createBarrierRule((filename) => loadWorkspaceRules(filename, packagedRuleSpecs));
/** Substitutes the rule's component and prop placeholders in its configured message. */
function formatRuleMessage(template, values) {
    return template
        .replaceAll("{{tagName}}", values.tagName)
        .replaceAll("{{matchedProps}}", values.matchedProps);
}
function isNameBoundaryCheck(boundaryCheck) {
    return [
        "discernibleButtonName",
        "imageAltPassthrough",
        "linkNamePassthrough",
        "controlLabelPassthrough",
        "dialogNamePassthrough",
        "iframeTitlePassthrough",
    ].includes(boundaryCheck || "");
}
function flushPendingReports(pending) {
    if (pending.flushed)
        return;
    pending.flushed = true;
    const nameReports = pending.reports.filter((report) => isNameBoundaryCheck(report.ruleSpec.evaluation?.boundaryCheck));
    const verifiedNameProps = [
        ...nameReports.map((report) => ({
            node: report.node,
            props: report.matchedProps,
        })),
        ...pending.validatedNameProps,
    ];
    for (const report of pending.reports) {
        if (report.definition &&
            report.ruleSpec.evaluation?.boundaryCheck === "restSpreadOrForwardRef" &&
            (nameReports.some((nameReport) => nameReport.node === report.node) ||
                pending.validatedNameProps.some((nameReport) => nameReport.node === report.node))) {
            continue;
        }
        let matchedProps = report.matchedProps;
        if (report.ruleSpec.evaluation?.boundaryCheck === "restSpreadOrForwardRef") {
            const coveredProps = new Set(verifiedNameProps
                .filter((nameReport) => nameReport.node === report.node)
                .flatMap((nameReport) => nameReport.props));
            matchedProps = matchedProps.filter((prop) => !coveredProps.has(prop));
        }
        if (matchedProps.length === 0)
            continue;
        report.context.report({
            node: report.reportNode || report.node,
            message: formatRuleMessage(report.ruleSpec.message, {
                tagName: report.tagName,
                matchedProps: matchedProps.join(", "),
            }),
        });
    }
}
function getStaticJSXAttribute(openingElement, name) {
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
function hasJSXChildContent(openingElement) {
    const element = openingElement.parent;
    return Boolean(element?.children?.some((child) => child.type === "JSXText"
        ? Boolean(child.value?.trim())
        : child.type === "JSXExpressionContainer" &&
            child.expression?.type !== "JSXEmptyExpression" &&
            !(child.expression?.type === "Literal" &&
                (child.expression.value === null ||
                    child.expression.value === false ||
                    child.expression.value === true ||
                    (typeof child.expression.value === "string" &&
                        !child.expression.value.trim())))));
}
function hasLocallyClosedPropsType(parameter, program) {
    const typedParameter = parameter;
    const annotation = typedParameter.typeAnnotation?.typeAnnotation;
    if (!annotation)
        return false;
    const isClosedTypeLiteral = (type) => type?.type === "TSTypeLiteral" &&
        !type.members?.some((member) => member.type === "TSIndexSignature");
    if (isClosedTypeLiteral(annotation))
        return true;
    if (annotation.type !== "TSTypeReference" ||
        annotation.typeName?.type !== "Identifier" ||
        !annotation.typeName.name) {
        return false;
    }
    let declaration;
    walkASTNodes(program, (current) => {
        if (current.type !== "TSInterfaceDeclaration" &&
            current.type !== "TSTypeAliasDeclaration") {
            return;
        }
        const candidate = current;
        if (candidate.id?.name === annotation.typeName?.name) {
            declaration = candidate;
            return false;
        }
    });
    if (!declaration)
        return false;
    if (declaration.type === "TSInterfaceDeclaration") {
        return (!declaration.extends?.length &&
            !declaration.body?.body?.some((member) => member.type === "TSIndexSignature"));
    }
    if (declaration.type === "TSTypeAliasDeclaration") {
        return isClosedTypeLiteral(declaration.typeAnnotation);
    }
    return false;
}
export { validateRulesConfig } from "./barrier-rule-config.js";
export { clearImportedComponentCache, checkComponentPassthrough, resolveAndEvaluateImportedComponent, } from "./boundary-analysis.js";
export { getTriggeredProps } from "./jsx-props.js";
export default rule;
