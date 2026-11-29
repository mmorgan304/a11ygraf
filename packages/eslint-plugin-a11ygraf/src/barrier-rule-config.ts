/**
 * Defines the runtime types and validation for a11ygraf barrier-rule configs.
 * It loads the nearest workspace rules file (or uses packaged rules), caches
 * validated results, and rejects malformed or unsupported settings before the
 * analyzer consumes them.
 */

// --- Rule Specification Interface ---
export interface BarrierRule {
  id: string;
  name: string;
  severity: "error" | "warning";
  match: {
    componentPattern: string;
    triggerAttributes: string[];
    excludeAttributes?: string[];
  };
  evaluation?: {
    boundaryCheck?:
      | "restSpreadOrForwardRef"
      | "explicitPropBinding"
      | "discernibleButtonName"
      | "imageAltPassthrough"
      | "linkNamePassthrough"
      | "controlLabelPassthrough"
      | "dialogNamePassthrough"
      | "iframeTitlePassthrough";
    requiredTargetProps?: string[];
    definitionCheck?: "restPropsPassthrough" | "restPropsReview";
    targetRequirements?: Record<
      string,
      {
        elements?: string[];
        roles?: string[];
      }
    >;
  };
  description?: string;
  message: string;
}

export interface BarrierRulesConfig {
  version?: string;
  rules: BarrierRule[];
}

export type TargetRequirements = NonNullable<
  BarrierRule["evaluation"]
>["targetRequirements"];

const workspaceRulesCache = new Map<
  string,
  { modifiedAt: number; size: number; rules: BarrierRule[] }
>();

/** Loads the nearest workspace rules file, caching valid rules and falling back when absent. */
export function loadWorkspaceRules(
  filename: string,
  fallbackRules: BarrierRule[]
): BarrierRule[] {
  let directory = path.dirname(path.resolve(filename));
  while (true) {
    const configPath = path.join(directory, "a11y-barrier-rules.json");
    if (fs.existsSync(configPath)) {
      try {
        const stat = fs.statSync(configPath);
        const cached = workspaceRulesCache.get(configPath);
        if (
          cached &&
          cached.modifiedAt === stat.mtimeMs &&
          cached.size === stat.size
        ) {
          return cached.rules;
        }
        const rules = validateRulesConfig(
          JSON.parse(fs.readFileSync(configPath, "utf8"))
        ).rules;
        workspaceRulesCache.set(configPath, {
          modifiedAt: stat.mtimeMs,
          size: stat.size,
          rules,
        });
        return rules;
      } catch (error) {
        throw new Error(
          `Unable to load accessibility rules from "${configPath}": ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    }

    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return fallbackRules;
}

/** Validates a rules document and supplies the default boundary check when omitted. */
export function validateRulesConfig(input: unknown): BarrierRulesConfig {
  if (!input || typeof input !== "object" || !("rules" in input)) {
    throw new Error('rules configuration must be an object with a "rules" array');
  }
  const config = input as { rules?: unknown };
  if (!Array.isArray(config.rules)) {
    throw new Error('"rules" must be an array');
  }

  const ids = new Set<string>();
  const rules = config.rules.map((candidate, index) => {
    const prefix = `rules[${index}]`;
    if (!candidate || typeof candidate !== "object") {
      throw new Error(`${prefix} must be an object`);
    }
    const rule = candidate as Partial<BarrierRule>;
    if (
      typeof rule.id !== "string" ||
      !/^[a-z0-9][a-z0-9-]*$/.test(rule.id) ||
      rule.id === "aria-passthrough"
    ) {
      throw new Error(`${prefix}.id must be a kebab-case rule id`);
    }
    if (ids.has(rule.id)) throw new Error(`duplicate rule id "${rule.id}"`);
    ids.add(rule.id);
    if (typeof rule.name !== "string" || !rule.name) {
      throw new Error(`${prefix}.name must be a non-empty string`);
    }
    if (rule.severity !== "error" && rule.severity !== "warning") {
      throw new Error(`${prefix}.severity must be "error" or "warning"`);
    }
    if (
      !rule.match ||
      typeof rule.match.componentPattern !== "string" ||
      !Array.isArray(rule.match.triggerAttributes) ||
      !rule.match.triggerAttributes.every((item) => typeof item === "string")
    ) {
      throw new Error(
        `${prefix}.match must include a componentPattern and string triggerAttributes`
      );
    }
    if (
      rule.match.excludeAttributes !== undefined &&
      (!Array.isArray(rule.match.excludeAttributes) ||
        !rule.match.excludeAttributes.every((item) => typeof item === "string"))
    ) {
      throw new Error(`${prefix}.match.excludeAttributes must be strings`);
    }
    // Compile here so an invalid pattern fails during config loading, not scanning.
    try {
      new RegExp(rule.match.componentPattern);
    } catch (error) {
      throw new Error(
        `${prefix}.match.componentPattern is not a valid regular expression: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    if (typeof rule.message !== "string" || !rule.message) {
      throw new Error(`${prefix}.message must be a non-empty string`);
    }
    // Evaluation options control analyzer behavior, so accept only supported values and shapes.
    if (rule.evaluation) {
      const {
        boundaryCheck,
        requiredTargetProps,
        definitionCheck,
        targetRequirements,
      } = rule.evaluation;
      if (
        boundaryCheck !== undefined &&
        boundaryCheck !== "restSpreadOrForwardRef" &&
        boundaryCheck !== "explicitPropBinding" &&
        boundaryCheck !== "discernibleButtonName" &&
        boundaryCheck !== "imageAltPassthrough" &&
        boundaryCheck !== "linkNamePassthrough" &&
        boundaryCheck !== "controlLabelPassthrough" &&
        boundaryCheck !== "dialogNamePassthrough" &&
        boundaryCheck !== "iframeTitlePassthrough"
      ) {
        throw new Error(`${prefix}.evaluation.boundaryCheck is not supported`);
      }
      if (
        requiredTargetProps !== undefined &&
        (!Array.isArray(requiredTargetProps) ||
          !requiredTargetProps.every((item) => typeof item === "string"))
      ) {
        throw new Error(`${prefix}.evaluation.requiredTargetProps must be strings`);
      }
      if (
        definitionCheck !== undefined &&
        definitionCheck !== "restPropsPassthrough" &&
        definitionCheck !== "restPropsReview"
      ) {
        throw new Error(`${prefix}.evaluation.definitionCheck is not supported`);
      }
      if (
        targetRequirements !== undefined &&
        (!targetRequirements ||
          typeof targetRequirements !== "object" ||
          Array.isArray(targetRequirements))
      ) {
        throw new Error(`${prefix}.evaluation.targetRequirements must be an object`);
      }
      for (const [propName, requirement] of Object.entries(
        targetRequirements || {}
      )) {
        if (
          !requirement ||
          typeof requirement !== "object" ||
          Array.isArray(requirement) ||
          (requirement.elements !== undefined &&
            (!Array.isArray(requirement.elements) ||
              !requirement.elements.every((item) => typeof item === "string"))) ||
          (requirement.roles !== undefined &&
            (!Array.isArray(requirement.roles) ||
              !requirement.roles.every((item) => typeof item === "string")))
        ) {
          throw new Error(
            `${prefix}.evaluation.targetRequirements.${propName} must contain string elements and roles`
          );
        }
      }
    }
    // Give downstream rule creation a consistent boundary check when none was configured.
    return {
      ...rule,
      evaluation: {
        ...rule.evaluation,
        boundaryCheck:
          rule.evaluation?.boundaryCheck || "restSpreadOrForwardRef",
      },
    } as BarrierRule;
  });

  // Preserve other config fields while replacing the input rules with validated copies.
  return {
    ...input,
    rules,
  } as BarrierRulesConfig;
}
import * as fs from "node:fs";
import * as path from "node:path";
