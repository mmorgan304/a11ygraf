import type { Rule } from "eslint";
import type * as ESTree from "estree";
import { getFunctionNode } from "./component-analysis-utils.js";
import { recordUsage } from "./graph-exporter.js";
import { loadImportedComponent, resolveNamespaceComponent } from "./imported-component.js";
import { getCurrentScope, type JSXOpeningElementNode, type ScopeVariable } from "./jsx-props.js";

/** Records direct, resolved JSX component usages without applying barrier rules. */
export const usageRule: Rule.RuleModule = {
  meta: { type: "suggestion", schema: [] },
  create(context) {
    const resolvedImports = new Map<string, ReturnType<typeof loadImportedComponent>>();
    return {
      JSXOpeningElement(node: Rule.Node) {
        const opening = node as unknown as JSXOpeningElementNode;
        const name = opening.name;
        const namespace = name?.type === "JSXMemberExpression" && name.object?.type === "JSXIdentifier"
          ? name.object.name : undefined;
        const member = name?.type === "JSXMemberExpression" && name.property?.type === "JSXIdentifier"
          ? name.property.name : undefined;
        const localName = namespace || (name?.type === "JSXIdentifier" ? name.name : undefined);
        if (!localName || (!namespace && !/^[A-Z]/.test(localName)) || (namespace && !member) || !node.loc) return;

        let scope = getCurrentScope(context, node);
        let variable: ScopeVariable | undefined;
        while (scope && !variable) {
          variable = scope.variables.find((candidate) => candidate.name === localName);
          scope = scope.upper;
        }
        const definition = variable?.defs?.[0]?.node as (ESTree.Node & {
          parent?: { source?: { value?: string } };
          imported?: { name?: string; value?: string };
        }) | undefined;
        if (!definition || variable?.defs.length !== 1) return;

        let componentId: string;
        if (namespace && member && definition.type === "ImportNamespaceSpecifier") {
          const cacheKey = `${namespace}.${member}`;
          let resolved = resolvedImports.get(cacheKey);
          if (!resolved) {
            resolved = resolveNamespaceComponent(context.sourceCode.ast as unknown as ESTree.Program, context.filename, namespace, member);
            resolvedImports.set(cacheKey, resolved);
          }
          if (!("node" in resolved)) return;
          componentId = `${resolved.filePath}::${resolved.name}`;
        } else if (definition.type === "ImportSpecifier" || definition.type === "ImportDefaultSpecifier") {
          const source = definition.parent?.source?.value;
          if (typeof source !== "string") return;
          const imported = definition.type === "ImportDefaultSpecifier"
            ? "default" : definition.imported?.name || definition.imported?.value;
          if (!imported) return;
          const cacheKey = `${source}::${imported}`;
          let resolved = resolvedImports.get(cacheKey);
          if (!resolved) {
            resolved = loadImportedComponent(context.filename, source, imported);
            resolvedImports.set(cacheKey, resolved);
          }
          if (!("node" in resolved)) return;
          componentId = `${resolved.filePath}::${resolved.name}`;
        } else {
          if (namespace || !getFunctionNode(definition)) return;
          componentId = `${context.filename}::${localName}`;
        }
        recordUsage({
          componentId,
          filePath: context.filename,
          line: node.loc.start.line,
          column: node.loc.start.column,
        });
      },
    };
  },
};
