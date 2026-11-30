/**
 * Resolves component definitions from local scopes or imports and coordinates
 * checks that configured props reach suitable rendered targets. It follows
 * supported component chains, delegates specialized accessible-name checks,
 * and returns forwarded, blocked, or unverified results with an optional trace.
 * Tracing is bounded, and uncertain or unsupported paths remain unverified.
 */
import type { Rule } from "eslint";
import type * as ESTree from "estree";
import type { BarrierRule, TargetRequirements } from "./barrier-rule-config.js";
import { clearImportedComponentCache, loadImportedComponent, resolveLocalComponent, resolveNamespaceComponent } from "./imported-component.js";
import {
  addLocalPropBindings,
  getComponentPropBindings,
  getComponentReturnStatements,
  getFunctionNode,
  walkASTNodes,
} from "./component-analysis-utils.js";
import {
  checkAccessibleNameWrapper,
  isNameBoundaryCheck,
} from "./accessible-name-analysis.js";
import { forwardsPropsInExpression, type ForwardingCheck } from "./prop-forwarding-analysis.js";
import { getCurrentScope, type JSXOpeningElementNode, type ScopeVariable } from "./jsx-props.js";

export type BoundaryStatus = "forwarded" | "blocked" | "unverified";

export interface BoundaryEvaluationResult {
  status: BoundaryStatus;
  definitionFilePath: string;
  definitionName?: string;
  reason?: string;
  trace?: string[];
}

interface TraceContext {
  filePath: string;
  program: ESTree.Program;
  visited: Set<string>;
  steps: string[];
  nativeProp?: string;
  knownValue?: string | number | boolean;
  knownValues?: ReadonlyMap<string, string | number | boolean | undefined>;
  budget: { remaining: number };
  depth: number;
}

/** Resolves a component binding at a JSX call site and checks its definition for forwarding. */
export function evaluateBoundaryPassthrough(
  context: Rule.RuleContext,
  node: Rule.Node,
  tagName: string,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"]
): BoundaryEvaluationResult {
  const currentFilePath = context.filename || (context as any).getFilename?.();
  let currentScope = getCurrentScope(context, node);
  const knownValues = new Map(
    matchedProps.map((prop) => [prop, getKnownCallSiteValue(node as unknown as JSXOpeningElementNode, prop)])
  );

  let variable: ScopeVariable | undefined;

  while (currentScope) {
    if (currentScope.variables) {
      variable = currentScope.variables.find((v) => v.name === tagName);
      if (variable) break;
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

  const defNode = variable.defs[0].node as Rule.Node & {
    parent?: { source?: { value?: string } };
    imported?: { name?: string };
  };

  if (defNode.type === "ImportSpecifier" || defNode.type === "ImportDefaultSpecifier") {
    const importSource = defNode.parent?.source?.value;
    if (importSource && typeof importSource === "string") {
      const importedName =
        defNode.type === "ImportSpecifier" && defNode.imported?.name
          ? defNode.imported.name
          : "default";
      return resolveAndEvaluateImportedComponent(
        currentFilePath,
        importSource,
        importedName,
        matchedProps,
        evaluation,
        undefined,
        knownValues
      );
    }
    return {
      status: "unverified",
      definitionFilePath: currentFilePath,
      reason: "import source could not be read from the component import",
    };
  }

  const steps: string[] = [];
  return {
    ...checkComponentPassthrough(
      defNode as unknown as ESTree.Node,
      matchedProps,
      evaluation,
      { filePath: currentFilePath, program: context.sourceCode.ast as unknown as ESTree.Program, visited: new Set(), steps,
        knownValues,
        budget: { remaining: 128 }, depth: 0 }
    ),
    definitionFilePath: currentFilePath,
    definitionName: tagName,
    trace: steps.length ? [...new Set(steps)] : undefined,
  };
}

/** Loads an imported component and evaluates it using the same forwarding rules as local code. */
export function resolveAndEvaluateImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"] = {
    boundaryCheck: "restSpreadOrForwardRef",
  },
  knownValue?: string | number | boolean,
  knownValues?: ReadonlyMap<string, string | number | boolean | undefined>
): BoundaryEvaluationResult {
  const imported = loadImportedComponent(
    currentFilePath,
    importSource,
    exportedName
  );
  if ("reason" in imported) {
    return {
      status: "unverified",
      definitionFilePath: imported.filePath,
      reason: imported.reason,
    };
  }

  const steps: string[] = [];
  return {
    ...checkComponentPassthrough(imported.node, matchedProps, evaluation, {
      filePath: imported.filePath, program: imported.program, visited: new Set(), steps, knownValue, knownValues,
      budget: { remaining: 128 }, depth: 0,
    }),
    definitionFilePath: imported.filePath,
    definitionName: imported.name,
    trace: steps.length ? [...new Set(steps)] : undefined,
  };
}

export { clearImportedComponentCache };

/** Determines whether every inspected render path forwards the requested props. */
export function checkComponentPassthrough(
  defNode: ESTree.Node,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"] = {
    boundaryCheck: "restSpreadOrForwardRef",
  },
  traceContext?: TraceContext
): Pick<BoundaryEvaluationResult, "status" | "reason"> {
  const fnNode = getFunctionNode(defNode);
  if (!fnNode) {
    return {
      status: "unverified",
      reason: "component definition is not a supported function",
    };
  }

  const boundaryCheck = evaluation?.boundaryCheck;

  if (isNameBoundaryCheck(boundaryCheck)) {
    return checkAccessibleNameWrapper(fnNode, matchedProps, boundaryCheck);
  }

  if (hasUnsupportedWrapper(defNode)) {
    return { status: "unverified", reason: "component wrapper is not supported" };
  }

  if (!fnNode.params || fnNode.params.length === 0) {
    return { status: "blocked" };
  }

  if (
    boundaryCheck !== "restSpreadOrForwardRef" &&
    boundaryCheck !== "explicitPropBinding"
  ) {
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
  addLocalPropBindings(fnNode.body, bindings);

  const followChild = traceContext
    ? (target: JSXOpeningElementNode, prop: string, childProp: string): ForwardingCheck => {
        const jsxName = target.name;
        const namespace = jsxName?.type === "JSXMemberExpression" && jsxName.object?.type === "JSXIdentifier"
          ? jsxName.object.name : undefined;
        const member = jsxName?.type === "JSXMemberExpression" && jsxName.property?.type === "JSXIdentifier"
          ? jsxName.property.name : undefined;
        const name = jsxName?.type === "JSXIdentifier" ? jsxName.name
          : namespace && member ? `${namespace}.${member}` : undefined;
        // Bound total recursive work so unusually large component graphs remain unverified.
        if (traceContext.budget.remaining-- <= 0) {
          traceContext.steps.push("Component tracing limit reached");
          return "unverified";
        }
        if (!name || isShadowedInFunction(fnNode, namespace || name)) {
          traceContext.steps.push(`Could not resolve child for ${prop}: dynamic or locally shadowed component`);
          return "unverified";
        }
        const child = namespace && member
          ? resolveNamespaceComponent(traceContext.program, traceContext.filePath, namespace, member)
          : resolveLocalComponent(traceContext.program, traceContext.filePath, name);
        if ("reason" in child) {
          traceContext.steps.push(`${name} (${traceContext.filePath}): ${child.reason}`);
          return "unverified";
        }
        if (hasUnsupportedWrapper(child.node)) {
          traceContext.steps.push(`${name} (${child.filePath}): component wrapper is not supported`);
          return "unverified";
        }
        const nativeProp = traceContext.nativeProp || prop;
        // Include the prop mapping in the key so cycles stop without merging distinct traces.
        const key = `${child.filePath}:${child.node.range?.[0] ?? child.name}:${childProp}:${nativeProp}`;
        if (traceContext.visited.has(key) || traceContext.visited.size >= 16) {
          traceContext.steps.push(`${name} (${child.filePath}): cyclic or excessive component chain`);
          return "unverified";
        }
        const nextContext: TraceContext = {
          filePath: child.filePath,
          program: child.program,
          visited: new Set(traceContext.visited).add(key),
          steps: traceContext.steps,
          nativeProp,
          knownValue: traceContext.knownValues?.get(prop) ?? traceContext.knownValue,
          budget: traceContext.budget,
          depth: traceContext.depth + 1,
        };
        const index = traceContext.steps.length;
        traceContext.steps.push("");
        const result = checkComponentPassthrough(child.node, [childProp], {
          ...evaluation,
          requiredTargetProps: undefined,
        }, nextContext);
        traceContext.steps[index] = `${name} (${child.filePath}): ${prop} -> ${childProp} (${result.status}${result.reason ? `: ${result.reason}` : ""})`;
        return result.status;
      }
    : undefined;
  const recordTarget = traceContext && traceContext.depth > 0
    ? (target: JSXOpeningElementNode, prop: string) => {
        traceContext.steps.push(`Candidate target <${target.name?.name}> (${traceContext.filePath}): ${prop}`);
      }
    : undefined;

  const propsToCheck =
    evaluation?.requiredTargetProps?.filter((prop) =>
      matchedProps.includes(prop)
    ) || matchedProps;
  const returnStatements = getComponentReturnStatements(fnNode.body);
  if (returnStatements.length === 0) {
    return {
      status: "unverified",
      reason: "component has no return expression to inspect",
    };
  }

  const returnResults = returnStatements.map((ret) =>
    !ret.argument
      ? "forwarded"
      : forwardsPropsInExpression(
          ret.argument,
          propsToCheck,
          bindings,
          boundaryCheck,
          evaluation?.targetRequirements,
          followChild,
          traceContext?.nativeProp,
          traceContext?.knownValue,
          recordTarget,
          traceContext?.knownValues
        )
  );
  if (returnResults.includes("blocked")) {
    // Recheck each prop separately to distinguish definite failures from value-dependent branches.
    const propResults = propsToCheck.map((prop) => {
      const results = returnStatements.map((ret) =>
        !ret.argument
          ? "forwarded"
          : forwardsPropsInExpression(
              ret.argument,
              [prop],
              bindings,
              boundaryCheck,
              evaluation?.targetRequirements,
              followChild,
              traceContext?.nativeProp,
              traceContext?.knownValue,
              recordTarget,
              traceContext?.knownValues
            )
      );
      return { prop, results };
    });
    const blockedProps = propResults.filter(({ results }) => results.includes("blocked"));
    if (propsToCheck.length > 0 && blockedProps.length === 0) {
      return { status: "unverified", reason: "component trace could not be completed consistently" };
    }
    if (
      blockedProps.length > 0 && blockedProps.every(
        ({ prop, results }) =>
          (results.some((result) => result !== "blocked") ||
            hasConditionalAlternative(returnStatements, prop, bindings, boundaryCheck, evaluation?.targetRequirements, followChild, traceContext?.nativeProp, traceContext?.knownValues?.get(prop) ?? traceContext?.knownValue)) &&
          hasPropDependentBranch(fnNode.body, bindings, [prop])
      )
    ) {
      return {
        status: "unverified",
        reason: "a render branch depends on the supplied prop value",
      };
    }
    return { status: "blocked" };
  }
  if (returnResults.includes("unverified")) {
    return {
      status: "unverified",
      reason: "returned JSX has no supported target to verify",
    };
  }
  if (traceContext && traceContext.depth > 0 &&
      returnStatements.some((ret) => !ret.argument || hasNullishReturn(ret.argument))) {
    return { status: "unverified", reason: "child may render no target" };
  }
  return { status: "forwarded" };
}

/** Reads a call-site prop value only when its final value can be determined statically. */
function getKnownCallSiteValue(opening: JSXOpeningElementNode, prop: string): string | number | boolean | undefined {
  let result: string | number | boolean | undefined;
  for (const attribute of opening.attributes) {
    if (attribute.type === "JSXSpreadAttribute") {
      // A spread could provide or override the prop, so its value is no longer known.
      result = undefined;
      continue;
    }
    if (attribute.name?.name !== prop) continue;
    const value = attribute.value as unknown as
      | { type: string; value?: unknown; expression?: ESTree.Node }
      | null | undefined;
    if (!value) {
      result = true;
    } else if (value.type === "Literal" &&
        (typeof value.value === "string" || typeof value.value === "boolean" || typeof value.value === "number")) {
      result = value.value;
    } else if (value.type === "JSXExpressionContainer") {
      const expression = value.expression;
      result = expression?.type === "Literal" &&
        (typeof expression.value === "string" || typeof expression.value === "boolean" || typeof expression.value === "number")
        ? expression.value : undefined;
    } else {
      result = undefined;
    }
  }
  return result;
}

/** Detects whether an expression can return null or undefined, including conditional branches. */
function hasNullishReturn(expression: ESTree.Node): boolean {
  return (expression.type === "Literal" && expression.value === null) ||
    (expression.type === "Identifier" && expression.name === "undefined") ||
    (expression.type === "ConditionalExpression" &&
      (hasNullishReturn(expression.consequent) || hasNullishReturn(expression.alternate)));
}

/** Checks whether either branch of a conditional may avoid blocking the supplied prop. */
function hasConditionalAlternative(
  returns: ESTree.ReturnStatement[],
  prop: string,
  bindings: NonNullable<ReturnType<typeof getComponentPropBindings>>,
  boundaryCheck: NonNullable<BarrierRule["evaluation"]>["boundaryCheck"],
  requirements: TargetRequirements,
  followChild?: (target: JSXOpeningElementNode, prop: string, childProp: string) => ForwardingCheck,
  nativeProp?: string,
  knownValue?: string | number | boolean
): boolean {
  return returns.some(({ argument }) => {
    if (argument?.type !== "ConditionalExpression") return false;
    return [argument.consequent, argument.alternate].some((branch) =>
      forwardsPropsInExpression(branch, [prop], bindings, boundaryCheck, requirements, followChild, nativeProp, knownValue) !== "blocked"
    );
  });
}

/** Checks whether a component-local declaration shadows a child component name. */
function isShadowedInFunction(fn: ESTree.Function, name: string): boolean {
  let shadowed = false;
  const checkBinding = (binding: ESTree.Node) => {
    walkASTNodes(binding, (node) => {
      if (node.type === "Identifier" && node.name === name) shadowed = true;
    });
  };
  for (const param of fn.params) checkBinding(param);
  const checkDeclarations = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(checkDeclarations);
      return;
    }
    const node = value as Record<string, unknown>;
    if (node.type === "FunctionDeclaration") {
      const id = node.id as { name?: string } | null;
      if (id?.name === name) shadowed = true;
      return;
    }
    if (node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") return;
    if (node.type === "ClassDeclaration" || node.type === "CatchClause") {
      const binding = (node.type === "ClassDeclaration" ? node.id : node.param) as ESTree.Node | null;
      if (binding) checkBinding(binding);
    }
    for (const [key, child] of Object.entries(node)) {
      if (!["parent", "loc", "range"].includes(key)) checkDeclarations(child);
    }
  };
  checkDeclarations(fn.body);
  walkASTNodes(fn.body, (node) => {
    if (node.type === "VariableDeclarator") {
      checkBinding((node as unknown as ESTree.VariableDeclarator).id);
      return false;
    }
  });
  return shadowed;
}

/** Allows only the supported React memo and forwardRef call wrappers. */
function hasUnsupportedWrapper(node: ESTree.Node): boolean {
  if (node.type !== "VariableDeclarator" || node.init?.type !== "CallExpression") return false;
  const callee = node.init.callee;
  return !(callee.type === "Identifier" && ["memo", "forwardRef"].includes(callee.name)) &&
    !(callee.type === "MemberExpression" && !callee.computed &&
      callee.object.type === "Identifier" && callee.object.name === "React" &&
      callee.property.type === "Identifier" && ["memo", "forwardRef"].includes(callee.property.name));
}

/** Determines whether render conditions depend on one of the supplied props or its local alias. */
function hasPropDependentBranch(
  body: ESTree.Node,
  bindings: NonNullable<ReturnType<typeof getComponentPropBindings>>,
  props: string[]
): boolean {
  const names = new Set(
    props.flatMap((prop) => {
      const local = bindings.explicitNames.get(prop);
      return local ? [local] : [];
    })
  );
  const objects = new Set(
    [bindings.propsObjectName, bindings.restName].filter(
      (name): name is string => Boolean(name)
    )
  );
  walkASTNodes(body, (node) => {
    if (node.type !== "VariableDeclarator") return;
    const declaration = node as unknown as ESTree.VariableDeclarator;
    if (
      declaration.id.type !== "ObjectPattern" ||
      declaration.init?.type !== "Identifier" ||
      !objects.has(declaration.init.name)
    ) return;
    const localBindings = getComponentPropBindings(declaration.id);
    for (const prop of props) {
      const local = localBindings?.explicitNames.get(prop);
      if (local) names.add(local);
    }
  });

  let dependent = false;
  walkASTNodes(body, (node) => {
    if (node.type !== "IfStatement" && node.type !== "ConditionalExpression") return;
    const test = (node as unknown as ESTree.IfStatement | ESTree.ConditionalExpression).test;
    walkASTNodes(test, (part) => {
      if (part.type === "Identifier" && names.has(String(part.name))) {
        dependent = true;
      } else if (part.type === "MemberExpression") {
        const member = part as unknown as ESTree.MemberExpression;
        if (
          member.object.type === "Identifier" &&
          (names.has(member.object.name) ||
            (objects.has(member.object.name) &&
              ((!member.computed && member.property.type === "Identifier" && props.includes(member.property.name)) ||
                (member.computed && member.property.type === "Literal" && typeof member.property.value === "string" && props.includes(member.property.value)))))
        ) dependent = true;
        return false;
      }
    });
  });
  return dependent;
}
