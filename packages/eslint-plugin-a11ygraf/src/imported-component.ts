/** Resolves and caches local imported component ASTs for boundary analysis. */
import * as fs from "node:fs";
import * as path from "node:path";
import { parse } from "@typescript-eslint/parser";
import type * as ESTree from "estree";

interface ParsedImportedFile {
  modifiedAt: number;
  size: number;
  ast: ESTree.Program;
  components: Map<string, ESTree.Node | null>;
}

export type ImportedComponentResult =
  | { node: ESTree.Node; filePath: string }
  | { filePath: string; reason: string };

const parsedImportedFiles = new Map<string, ParsedImportedFile>();
const maxCachedImportedFiles = 256;
const extensions = [".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts"];

/** Resolves and parses an imported module, returning its requested component or a reason it could not be checked. */
export function loadImportedComponent(
  currentFilePath: string,
  importSource: string,
  exportedName: string
): ImportedComponentResult {
  const resolvedPath = resolveFilePath(
    path.dirname(currentFilePath),
    importSource
  );
  if (!resolvedPath) {
    return {
      filePath: currentFilePath,
      reason: `import "${importSource}" could not be resolved`,
    };
  }

  try {
    const component = findImportedComponent(resolvedPath, exportedName);
    if (!component) {
      return {
        filePath: resolvedPath,
        reason: `component "${exportedName}" was not found as a supported export`,
      };
    }
    return { filePath: resolvedPath, node: component };
  } catch (error) {
    return {
      filePath: resolvedPath,
      reason: `imported component could not be parsed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

/** Drops parsed modules so subsequent lookups reread their current contents. */
export function clearImportedComponentCache(): void {
  parsedImportedFiles.clear();
}

/** Retrieves a component from the parsed-file cache, refreshing stale entries and evicting old ones. */
function findImportedComponent(
  filePath: string,
  exportedName: string
): ESTree.Node | null {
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
      components: new Map(),
    };
  }

  if (!cached.components.has(exportedName)) {
    cached.components.set(
      exportedName,
      findComponentNodeInAST(cached.ast, exportedName)
    );
  }
  parsedImportedFiles.delete(filePath);
  parsedImportedFiles.set(filePath, cached);
  while (parsedImportedFiles.size > maxCachedImportedFiles) {
    const oldestPath = parsedImportedFiles.keys().next().value;
    if (oldestPath === undefined) break;
    parsedImportedFiles.delete(oldestPath);
  }
  return cached.components.get(exportedName) || null;
}

/** Finds a named function or variable component among a module's top-level exports and declarations. */
function findComponentNodeInAST(
  ast: ESTree.Program,
  exportedName: string
): ESTree.Node | null {
  for (const statement of ast.body) {
    if (statement.type === "ExportNamedDeclaration" && statement.declaration) {
      const declaration = statement.declaration;
      if (
        declaration.type === "FunctionDeclaration" &&
        declaration.id?.name === exportedName
      ) {
        return declaration;
      }
      if (declaration.type === "VariableDeclaration") {
        for (const variable of declaration.declarations) {
          if (
            variable.id.type === "Identifier" &&
            variable.id.name === exportedName
          ) {
            return variable;
          }
        }
      }
    } else if (
      statement.type === "FunctionDeclaration" &&
      statement.id?.name === exportedName
    ) {
      return statement;
    } else if (statement.type === "VariableDeclaration") {
      for (const variable of statement.declarations) {
        if (
          variable.id.type === "Identifier" &&
          variable.id.name === exportedName
        ) {
          return variable;
        }
      }
    }
  }
  return null;
}

/** Resolves an import path directly or by trying the supported source extensions. */
function resolveFilePath(baseDir: string, relativePath: string): string | null {
  const candidate = path.resolve(baseDir, relativePath);
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  for (const extension of extensions) {
    const candidateWithExtension = candidate + extension;
    if (
      fs.existsSync(candidateWithExtension) &&
      fs.statSync(candidateWithExtension).isFile()
    ) {
      return candidateWithExtension;
    }
  }

  return null;
}
