import type * as ESTree from "estree";
export type ImportedComponentResult = {
    node: ESTree.Node;
    filePath: string;
    program: ESTree.Program;
    name: string;
} | {
    filePath: string;
    reason: string;
};
/** Resolves and parses an imported module, returning its requested component or a reason it could not be checked. */
export declare function loadImportedComponent(currentFilePath: string, importSource: string, exportedName: string): ImportedComponentResult;
/** Drops parsed modules so subsequent lookups reread their current contents. */
export declare function clearImportedComponentCache(): void;
/** Resolves a top-level JSX binding without treating external packages as verified. */
export declare function resolveLocalComponent(program: ESTree.Program, filePath: string, name: string, visited?: Set<string>): ImportedComponentResult;
export declare function resolveNamespaceComponent(program: ESTree.Program, filePath: string, namespace: string, name: string): ImportedComponentResult;
