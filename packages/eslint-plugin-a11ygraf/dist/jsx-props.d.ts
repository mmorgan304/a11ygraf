import type { Rule } from "eslint";
import type * as ESTree from "estree";
export interface JSXAttributeNode extends ESTree.BaseNode {
    type: "JSXAttribute";
    name?: {
        type: "JSXIdentifier";
        name: string;
    };
    value?: ESTree.Node | null;
}
interface JSXSpreadAttributeNode extends ESTree.BaseNode {
    type: "JSXSpreadAttribute";
    argument: ESTree.Node;
}
type JSXAttributeOrSpread = JSXAttributeNode | JSXSpreadAttributeNode;
export interface JSXOpeningElementNode extends ESTree.BaseNode {
    type: "JSXOpeningElement";
    name?: {
        type: "JSXIdentifier" | string;
        name?: string;
        object?: {
            type: string;
            name?: string;
        };
        property?: {
            type: string;
            name?: string;
        };
    };
    attributes: JSXAttributeOrSpread[];
}
interface ScopeDef {
    type: string;
    node: ESTree.Node;
}
export interface ScopeVariable {
    name: string;
    defs: ScopeDef[];
    identifiers?: ESTree.Node[];
}
interface ESLintScope {
    variables: ScopeVariable[];
    upper: ESLintScope | null;
}
export interface TriggeredProps {
    matchedProps: string[];
    hasUnknownSpread: boolean;
}
export declare function getCurrentScope(context: Rule.RuleContext, node: Rule.Node): ESLintScope | null;
export declare function getTriggeredProps(attributes: JSXAttributeOrSpread[], triggerAttributes: string[], scope: ESLintScope | null, excludeAttributes?: string[]): TriggeredProps;
export declare function getStaticPropertyName(key: ESTree.Node): string | undefined;
export {};
