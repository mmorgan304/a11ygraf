/** Resolves and caches local imported component ASTs for boundary analysis. */
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import ts from "typescript";
const parsedImportedFiles = new Map();
const maxCachedImportedFiles = 256;
/** Resolves and parses an imported module, returning its requested component or a reason it could not be checked. */
export function loadImportedComponent(currentFilePath, importSource, exportedName) {
    return resolveExport(currentFilePath, importSource, exportedName, new Set());
}
function resolveExport(currentFilePath, importSource, exportedName, visited) {
    const resolvedPath = resolveFilePath(currentFilePath, importSource);
    if (!resolvedPath) {
        return {
            filePath: currentFilePath,
            reason: `import "${importSource}" could not be resolved`,
        };
    }
    try {
        const key = `${resolvedPath}::${exportedName}`;
        if (visited.has(key) || visited.size >= 32) {
            return { filePath: resolvedPath, reason: "cyclic or excessive re-export chain" };
        }
        const nextVisited = new Set(visited).add(key);
        const program = getParsedFile(resolvedPath).ast;
        for (const statement of program.body) {
            if (statement.type === "ExportDefaultDeclaration" && exportedName === "default") {
                const declaration = statement.declaration;
                if (declaration.type === "Identifier") {
                    return resolveLocalComponent(program, resolvedPath, declaration.name, nextVisited);
                }
                if (declaration.type === "FunctionDeclaration") {
                    const node = { ...declaration, type: "FunctionExpression" };
                    return { filePath: resolvedPath, program, node, name: "default" };
                }
                if (declaration.type === "ArrowFunctionExpression" || declaration.type === "FunctionExpression") {
                    return { filePath: resolvedPath, program, node: declaration, name: "default" };
                }
                return { filePath: resolvedPath, reason: "default export is not a supported component declaration" };
            }
            if (statement.type === "ExportNamedDeclaration") {
                if (statement.declaration) {
                    const node = findDeclaration(statement.declaration, exportedName);
                    if (node)
                        return { filePath: resolvedPath, program, node, name: exportedName };
                }
                for (const specifier of statement.specifiers) {
                    if (specifier.type !== "ExportSpecifier")
                        continue;
                    const exported = specifier.exported.type === "Identifier"
                        ? specifier.exported.name : String(specifier.exported.value);
                    const local = specifier.local.type === "Identifier"
                        ? specifier.local.name : String(specifier.local.value);
                    if (exported !== exportedName)
                        continue;
                    if (statement.source && typeof statement.source.value === "string") {
                        return resolveExport(resolvedPath, statement.source.value, local, nextVisited);
                    }
                    return resolveLocalComponent(program, resolvedPath, local, nextVisited);
                }
            }
            if (statement.type === "ExportAllDeclaration" && exportedName !== "default" &&
                typeof statement.source.value === "string") {
                const result = resolveExport(resolvedPath, statement.source.value, exportedName, nextVisited);
                if ("node" in result)
                    return result;
            }
        }
        return {
            filePath: resolvedPath,
            reason: `component "${exportedName}" was not found as a supported export`,
        };
    }
    catch (error) {
        return {
            filePath: resolvedPath,
            reason: `imported component could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
}
/** Drops parsed modules so subsequent lookups reread their current contents. */
export function clearImportedComponentCache() {
    parsedImportedFiles.clear();
}
/** Retrieves a component from the parsed-file cache, refreshing stale entries and evicting old ones. */
function getParsedFile(filePath) {
    const stat = fs.statSync(filePath);
    let cached = parsedImportedFiles.get(filePath);
    if (!cached ||
        cached.modifiedAt !== stat.mtimeMs ||
        cached.size !== stat.size) {
        const code = fs.readFileSync(filePath, "utf-8");
        const ast = parse(code, {
            jsx: true,
            loc: true,
            range: true,
        });
        cached = {
            modifiedAt: stat.mtimeMs,
            size: stat.size,
            ast,
        };
    }
    parsedImportedFiles.delete(filePath);
    parsedImportedFiles.set(filePath, cached);
    while (parsedImportedFiles.size > maxCachedImportedFiles) {
        const oldestPath = parsedImportedFiles.keys().next().value;
        if (oldestPath === undefined)
            break;
        parsedImportedFiles.delete(oldestPath);
    }
    return cached;
}
function findDeclaration(declaration, name) {
    if (declaration.type === "FunctionDeclaration" && declaration.id?.name === name) {
        return declaration;
    }
    if (declaration.type === "VariableDeclaration") {
        for (const variable of declaration.declarations) {
            if (variable.id.type === "Identifier" && variable.id.name === name) {
                return variable;
            }
        }
    }
    return null;
}
/** Resolves a top-level JSX binding without treating external packages as verified. */
export function resolveLocalComponent(program, filePath, name, visited = new Set()) {
    for (const statement of program.body) {
        if (statement.type === "ImportDeclaration" && typeof statement.source.value === "string") {
            const specifier = statement.specifiers.find((item) => item.local.name === name);
            if (!specifier || specifier.type === "ImportNamespaceSpecifier")
                continue;
            const importedName = specifier.type === "ImportDefaultSpecifier"
                ? "default"
                : specifier.imported.type === "Identifier"
                    ? specifier.imported.name : String(specifier.imported.value);
            return resolveExport(filePath, statement.source.value, importedName, visited);
        }
        const declaration = statement.type === "ExportNamedDeclaration"
            ? statement.declaration : statement;
        if (declaration) {
            const node = findDeclaration(declaration, name);
            if (node)
                return { node, program, filePath, name };
        }
    }
    return { filePath, reason: `component "${name}" could not be resolved` };
}
export function resolveNamespaceComponent(program, filePath, namespace, name) {
    for (const statement of program.body) {
        if (statement.type !== "ImportDeclaration" || typeof statement.source.value !== "string")
            continue;
        if (statement.specifiers.some((specifier) => specifier.type === "ImportNamespaceSpecifier" && specifier.local.name === namespace)) {
            return resolveExport(filePath, statement.source.value, name, new Set());
        }
    }
    return { filePath, reason: `namespace "${namespace}" could not be resolved` };
}
/** Uses the project's TypeScript configuration to resolve relative imports and aliases. */
function resolveFilePath(currentFilePath, importSource) {
    const configPath = ts.findConfigFile(path.dirname(currentFilePath), ts.sys.fileExists, "tsconfig.json")
        || ts.findConfigFile(path.dirname(currentFilePath), ts.sys.fileExists, "jsconfig.json");
    let options = { allowJs: true, moduleResolution: ts.ModuleResolutionKind.Node10 };
    if (configPath) {
        const config = ts.readConfigFile(configPath, ts.sys.readFile);
        if (!config.error) {
            options = { ...options, ...ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath)).options };
        }
    }
    const resolved = ts.resolveModuleName(importSource, currentFilePath, options, ts.sys).resolvedModule;
    if (!resolved || resolved.isExternalLibraryImport ||
        resolved.resolvedFileName.split(/[\\/]/).includes("node_modules") ||
        resolved.resolvedFileName.endsWith(".d.ts"))
        return null;
    return path.resolve(resolved.resolvedFileName);
}
