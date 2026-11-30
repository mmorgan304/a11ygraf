/**
 * Resolves component definitions in project-local modules so boundary analysis
 * can inspect their ASTs. It uses TypeScript module resolution for relative
 * imports and path aliases, follows supported default, named, namespace, and
 * re-export forms, and caches parsed files with bounded size and freshness
 * checks. External packages and unsupported or unresolved exports are returned
 * as unverified reasons rather than treated as confirmed component definitions.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import type * as ESTree from "estree";
import ts from "typescript";
import { parseDocument } from "yaml";

interface ParsedImportedFile {
  modifiedAt: number;
  size: number;
  ast: ESTree.Program;
}

export type ImportedComponentResult =
  | { node: ESTree.Node; filePath: string; program: ESTree.Program; name: string }
  | { filePath: string; reason: string };

const parsedImportedFiles = new Map<string, ParsedImportedFile>();
const maxCachedImportedFiles = 256;
const workspaceRoots = new Map<string, Set<string> | null>();
const workspacePackages = new Map<string, Set<string>>();

/** Resolves and parses an imported module, returning its requested component or a reason it could not be checked. */
export function loadImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string
): ImportedComponentResult {
  return resolveExport(currentFilePath, importSource, exportedName, new Set());
}

/** Follows an export through local modules and re-exports until its declaration is found. */
function resolveExport(
  currentFilePath: string,
  importSource: string,
  exportedName: string,
  visited: Set<string>
): ImportedComponentResult {
  const resolvedPath = resolveFilePath(currentFilePath, importSource);
  if (!resolvedPath) {
    return {
      filePath: currentFilePath,
      reason: `import "${importSource}" could not be resolved`,
    };
  }

  try {
    // Track file/export pairs to stop cycles and cap excessively long re-export chains.
    const key = `${resolvedPath}::${exportedName}`;
    if (visited.has(key) || visited.size >= 32) {
      return { filePath: resolvedPath, reason: "cyclic or excessive re-export chain" };
    }
    const nextVisited = new Set(visited).add(key);
    const program = getParsedFile(resolvedPath).ast;
    for (const statement of program.body) {
      if (statement.type === "ExportDefaultDeclaration" && exportedName === "default") {
        const declaration = statement.declaration;
        // A default identifier refers to a local binding; inline functions are definitions themselves.
        if (declaration.type === "Identifier") {
          return resolveLocalComponent(program, resolvedPath, declaration.name, nextVisited);
        }
        if (declaration.type === "FunctionDeclaration") {
          const node: ESTree.FunctionExpression = { ...declaration, type: "FunctionExpression" };
          return { filePath: resolvedPath, program, node, name: declaration.id?.name || "default" };
        }
        if (declaration.type === "ArrowFunctionExpression" || declaration.type === "FunctionExpression") {
          return { filePath: resolvedPath, program, node: declaration, name: "default" };
        }
        return { filePath: resolvedPath, reason: "default export is not a supported component declaration" };
      }
      if (statement.type === "ExportNamedDeclaration") {
        if (statement.declaration) {
          const node = findDeclaration(statement.declaration, exportedName);
          if (node) return { filePath: resolvedPath, program, node, name: exportedName };
        }
        for (const specifier of statement.specifiers) {
          if (specifier.type !== "ExportSpecifier") continue;
          const exported = specifier.exported.type === "Identifier"
            ? specifier.exported.name : String(specifier.exported.value);
          const local = specifier.local.type === "Identifier"
            ? specifier.local.name : String(specifier.local.value);
          if (exported !== exportedName) continue;
          if (statement.source && typeof statement.source.value === "string") {
            // Re-export-from syntax continues lookup in the source module.
            return resolveExport(resolvedPath, statement.source.value, local, nextVisited);
          }
          return resolveLocalComponent(program, resolvedPath, local, nextVisited);
        }
      }
      if (statement.type === "ExportAllDeclaration" && exportedName !== "default" &&
          typeof statement.source.value === "string") {
        // Star exports forward named exports, but never a module's default export.
        const result = resolveExport(resolvedPath, statement.source.value, exportedName, nextVisited);
        if ("node" in result) return result;
      }
    }
    return {
      filePath: resolvedPath,
      reason: `component "${exportedName}" was not found as a supported export`,
    };
  } catch (error) {
    return {
      filePath: resolvedPath,
      reason: `imported component could not be parsed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/** Drops parsed modules and workspace membership so subsequent lookups refresh them. */
export function clearImportedComponentCache(): void {
  parsedImportedFiles.clear();
  workspaceRoots.clear();
  workspacePackages.clear();
}

/** Retrieves a component from the parsed-file cache, refreshing stale entries and evicting old ones. */
function getParsedFile(filePath: string): ParsedImportedFile {
  const stat = fs.statSync(filePath);
  let cached = parsedImportedFiles.get(filePath);
  if (
    !cached ||
    cached.modifiedAt !== stat.mtimeMs ||
    cached.size !== stat.size
  ) {
    const code = fs.readFileSync(filePath, "utf-8");
    const ast = parse(code, {
      jsx: true,
      loc: true,
      range: true,
    }) as unknown as ESTree.Program;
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
    if (oldestPath === undefined) break;
    parsedImportedFiles.delete(oldestPath);
  }
  return cached;
}

/** Finds a named function or variable declaration in a top-level declaration. */
function findDeclaration(declaration: ESTree.Node, name: string): ESTree.Node | null {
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
export function resolveLocalComponent(
  program: ESTree.Program,
  filePath: string,
  name: string,
  visited = new Set<string>()
): ImportedComponentResult {
  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration" && typeof statement.source.value === "string") {
      const specifier = statement.specifiers.find((item) => item.local.name === name);
      if (!specifier || specifier.type === "ImportNamespaceSpecifier") continue;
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
      if (node) return { node, program, filePath, name };
    }
  }
  return { filePath, reason: `component "${name}" could not be resolved` };
}

/** Resolves a component member accessed through an imported namespace. */
export function resolveNamespaceComponent(
  program: ESTree.Program,
  filePath: string,
  namespace: string,
  name: string
): ImportedComponentResult {
  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration" || typeof statement.source.value !== "string") continue;
    if (statement.specifiers.some((specifier) =>
      specifier.type === "ImportNamespaceSpecifier" && specifier.local.name === namespace
    )) {
      return resolveExport(filePath, statement.source.value, name, new Set());
    }
  }
  return { filePath, reason: `namespace "${namespace}" could not be resolved` };
}

/** Finds package directories declared by the nearest npm, Yarn, or pnpm workspace. */
function findWorkspacePackages(filePath: string): Set<string> | null {
  const start = path.dirname(filePath);
  if (workspaceRoots.has(start)) return workspaceRoots.get(start) || null;
  let directory = start;
  while (true) {
    const manifest = path.join(directory, "package.json");
    const pnpmManifest = path.join(directory, "pnpm-workspace.yaml");
    let patterns: unknown;
    if (fs.existsSync(pnpmManifest)) {
      const document = parseDocument(fs.readFileSync(pnpmManifest, "utf8"));
      if (document.errors.length) {
        throw new Error(`Invalid workspace manifest "${pnpmManifest}": ${document.errors[0].message}`);
      }
      const config: unknown = document.toJS();
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        throw new Error(`Invalid workspace manifest "${pnpmManifest}": expected an object`);
      }
      patterns = "packages" in config ? config.packages : [];
    } else if (fs.existsSync(manifest)) {
      const content = ts.readConfigFile(manifest, ts.sys.readFile);
      if (content.error) {
        throw new Error(`Invalid package manifest "${manifest}"`);
      }
      patterns = Array.isArray(content.config.workspaces)
        ? content.config.workspaces : content.config.workspaces?.packages;
    }
    if (patterns !== undefined) {
      if (!Array.isArray(patterns) || !patterns.every((item) => typeof item === "string")) {
        throw new Error(`Invalid workspace packages in "${directory}": expected an array of strings`);
      }
      let packages = workspacePackages.get(directory);
      if (!packages) {
        const includes = patterns.filter((item: string) => !item.startsWith("!"))
          .map((item: string) => `${item.replace(/[\\/]$/, "")}/package.json`);
        const excludes = [
          "**/node_modules/**",
          ...patterns.filter((item: string) => item.startsWith("!"))
            .map((item: string) => item.slice(1)),
        ];
        packages = new Set(includes.length
          ? ts.sys.readDirectory(directory, [".json"], excludes, includes)
            .map((item) => fs.realpathSync(path.dirname(item)))
          : []);
        workspacePackages.set(directory, packages);
      }
      workspaceRoots.set(start, packages);
      return packages;
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  workspaceRoots.set(start, null);
  return null;
}

/** Uses the project's TypeScript configuration to resolve relative imports and aliases. */
function resolveFilePath(currentFilePath: string, importSource: string): string | null {
  const configPath = ts.findConfigFile(path.dirname(currentFilePath), ts.sys.fileExists, "tsconfig.json")
    || ts.findConfigFile(path.dirname(currentFilePath), ts.sys.fileExists, "jsconfig.json");
  let options: ts.CompilerOptions = { allowJs: true, moduleResolution: ts.ModuleResolutionKind.Node10 };
  if (configPath) {
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    if (!config.error) {
      options = {
        ...options,
        ...ts.parseJsonConfigFileContent(
          config.config,
          { ...ts.sys, readDirectory: () => [] },
          path.dirname(configPath)
        ).options,
      };
    }
  }
  const resolved = ts.resolveModuleName(importSource, currentFilePath, options, ts.sys).resolvedModule;
  if (!resolved || resolved.resolvedFileName.endsWith(".d.ts")) return null;
  const realPath = fs.realpathSync(resolved.resolvedFileName);
  if (realPath.split(/[\\/]/).includes("node_modules")) return null;
  if (resolved.isExternalLibraryImport) {
    const packages = findWorkspacePackages(currentFilePath);
    if (!packages || ![...packages].some((directory) => {
      const relative = path.relative(directory, realPath);
      return relative && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    })) return null;
  }
  return realPath;
}
