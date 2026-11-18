import type * as ESTree from "estree";
export type ImportedComponentResult = {
    node: ESTree.Node;
    filePath: string;
} | {
    filePath: string;
    reason: string;
};
export declare function loadImportedComponent(currentFilePath: string, importSource: string, exportedName: string): ImportedComponentResult;
export declare function clearImportedComponentCache(): void;
