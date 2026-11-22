/** Resolves component definitions and coordinates their boundary analyses. */
import type { Rule } from "eslint";
import type * as ESTree from "estree";
import type { BarrierRule, TargetRequirements } from "./barrier-rule-config.js";
import { clearImportedComponentCache, loadImportedComponent } from "./imported-component.js";
import {
  getComponentPropBindings,
  getComponentReturnStatements,
  getFunctionNode,
} from "./component-analysis-utils.js";
import {
  checkAccessibleNameWrapper,
  isNameBoundaryCheck,
} from "./accessible-name-analysis.js";
import { forwardsPropsInExpression, type ForwardingCheck } from "./prop-forwarding-analysis.js";
import { getCurrentScope, type ScopeVariable } from "./jsx-props.js";

export type BoundaryStatus = "forwarded" | "blocked" | "unverified";

export interface BoundaryEvaluationResult {
  status: BoundaryStatus;
  definitionFilePath: string;
  reason?: string;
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
          : tagName;

      return resolveAndEvaluateImportedComponent(
        currentFilePath,
        importSource,
        importedName,
        matchedProps,
        evaluation
      );
    }
    return {
      status: "unverified",
      definitionFilePath: currentFilePath,
      reason: "import source could not be read from the component import",
    };
  }

  return {
    ...checkComponentPassthrough(
      defNode as unknown as ESTree.Node,
      matchedProps,
      evaluation
    ),
    definitionFilePath: currentFilePath,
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
  }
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

  return {
    ...checkComponentPassthrough(imported.node, matchedProps, evaluation),
    definitionFilePath: imported.filePath,
  };
}

export { clearImportedComponentCache };

/** Determines whether every inspected render path forwards the requested props. */
export function checkComponentPassthrough(
  defNode: ESTree.Node,
  matchedProps: string[],
  evaluation: BarrierRule["evaluation"] = {
    boundaryCheck: "restSpreadOrForwardRef",
  }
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
          evaluation?.targetRequirements
        )
  );
  if (returnResults.includes("blocked")) return { status: "blocked" };
  if (returnResults.includes("unverified")) {
    return {
      status: "unverified",
      reason: "returned JSX has no supported target to verify",
    };
  }
  return { status: "forwarded" };
}
