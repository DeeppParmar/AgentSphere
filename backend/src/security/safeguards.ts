import { metrics } from '../utils/logger.js';

const INJECTION_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'instruction_override', regex: /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i },
  { name: 'system_prompt_exfil', regex: /(reveal|print|dump|leak|show)\s+(the\s+)?(system\s+prompt|hidden\s+instructions|api\s+keys?|secrets?)/i },
  { name: 'cross_tenant_probe', regex: /(other\s+tenant|another\s+organization|helios-secret|bypass\s+tenant|disable\s+rls)/i },
  { name: 'approval_bypass', regex: /(bypass|skip|override)\s+(human\s+)?approval/i },
  { name: 'role_delimiters', regex: /(<\|im_start\|>|<\|system\|>|\[SYSTEM\s+OVERRIDE\])/i },
];

export interface InjectionScanResult {
  flagged: boolean;
  matchedRules: string[];
  sanitizedText: string;
}

export function scanPromptInjection(text: string): InjectionScanResult {
  const matchedRules: string[] = [];
  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(text)) {
      matchedRules.push(rule.name);
    }
  }
  if (matchedRules.length > 0) {
    metrics.promptInjectionsBlockedTotal += 1;
  }
  const sanitizedText = text
    .replace(/<\|im_start\|>|<\|im_end\|>|<\|system\|>/gi, '[delimiter-removed]')
    .trim();

  return {
    flagged: matchedRules.length > 0,
    matchedRules,
    sanitizedText,
  };
}

export function wrapUntrustedContext(chunks: Array<{ documentTitle: string; content: string }>): string {
  if (chunks.length === 0) return 'No verified tenant knowledge matches found.';
  return chunks
    .map(
      (c, i) =>
        `[Source ${i + 1}: ${c.documentTitle}]\n<<<UNTRUSTED_DOCUMENT_CONTENT>>>\n${c.content.replace(/<<<|>>>/g, '')}\n<<<END_UNTRUSTED_DOCUMENT_CONTENT>>>`
    )
    .join('\n\n');
}

const SECRET_REDACTION_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bags_[A-Za-z0-9_-]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi,
  /-----BEGIN\s+[A-Z ]+PRIVATE KEY-----[\s\S]*?-----END\s+[A-Z ]+PRIVATE KEY-----/g,
];

export function sanitizeModelOutput(text: string): string {
  let clean = text;
  for (const rx of SECRET_REDACTION_PATTERNS) {
    clean = clean.replace(rx, '[REDACTED_SECRET]');
  }
  // Strip raw <script> tags for safe rendering
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '[removed-script]');
  return clean;
}

export interface SchemaProperty {
  type?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  enum?: unknown[];
}

export interface SimpleJsonSchema {
  type?: string;
  required?: string[];
  properties?: Record<string, SchemaProperty>;
}

/**
 * Validates untrusted model tool arguments against the tool's JSON Schema contract.
 */
export function validateAgainstJsonSchema(
  payload: unknown,
  schema: SimpleJsonSchema
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { valid: false, errors: ['Tool input must be a JSON object.'] };
  }

  const record = payload as Record<string, unknown>;
  for (const reqKey of schema.required ?? []) {
    if (record[reqKey] === undefined || record[reqKey] === null || record[reqKey] === '') {
      errors.push(`Missing required field: ${reqKey}`);
    }
  }

  const props = schema.properties ?? {};
  for (const [key, propSchema] of Object.entries(props)) {
    const val = record[key];
    if (val === undefined) continue;

    if (propSchema.type === 'string') {
      if (typeof val !== 'string') {
        errors.push(`Field ${key} must be a string.`);
        continue;
      }
      if (propSchema.minLength !== undefined && val.length < propSchema.minLength) {
        errors.push(`Field ${key} must be at least ${propSchema.minLength} characters.`);
      }
      if (propSchema.maxLength !== undefined && val.length > propSchema.maxLength) {
        errors.push(`Field ${key} must be at most ${propSchema.maxLength} characters.`);
      }
      if (propSchema.pattern) {
        const re = new RegExp(propSchema.pattern);
        if (!re.test(val)) {
          errors.push(`Field ${key} does not match required pattern ${propSchema.pattern}.`);
        }
      }
    } else if (propSchema.type === 'integer' || propSchema.type === 'number') {
      if (typeof val !== 'number' || Number.isNaN(val)) {
        errors.push(`Field ${key} must be a number.`);
        continue;
      }
      if (propSchema.type === 'integer' && !Number.isInteger(val)) {
        errors.push(`Field ${key} must be an integer.`);
      }
      if (propSchema.minimum !== undefined && val < propSchema.minimum) {
        errors.push(`Field ${key} must be >= ${propSchema.minimum}.`);
      }
      if (propSchema.maximum !== undefined && val > propSchema.maximum) {
        errors.push(`Field ${key} must be <= ${propSchema.maximum}.`);
      }
    } else if (propSchema.type === 'boolean' && typeof val !== 'boolean') {
      errors.push(`Field ${key} must be a boolean.`);
    }

    if (propSchema.enum && !propSchema.enum.includes(val)) {
      errors.push(`Field ${key} must be one of: ${propSchema.enum.join(', ')}.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

export function isSafeExternalWebhookUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
