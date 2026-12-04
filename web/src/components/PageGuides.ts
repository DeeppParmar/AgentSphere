import type { UserRole } from '@/lib/auth';
import type { SectionGuideConfig } from './UxFeedback';

export const SECTION_GUIDES: Record<string, SectionGuideConfig> = {
  dashboard: {
    pageKey: 'dashboard',
    title: 'Workspace Overview',
    plainSummary:
      'This home screen gives you a live snapshot of how much your AI assistants have worked this month, whether any actions are waiting for a human decision, and recent conversations.',
    highlights: [
      'Check monthly AI usage and budget status before hitting hard safety limits.',
      'See if any sensitive actions (like creating refunds) are waiting for human review.',
      'Click any recent run to inspect step by step how the AI arrived at its answer.',
    ],
    glossary: [
      {
        term: 'Tokens',
        meaning: 'Small pieces of words the AI reads and writes. Roughly 1,000 tokens is about 750 words.',
      },
      {
        term: 'Simulated spend',
        meaning: 'Estimated cost shown for planning and budgeting. No real credit card is charged.',
      },
      {
        term: 'Pending human approvals',
        meaning: 'Tasks paused automatically because the AI wants to make a change (such as issuing a credit).',
      },
    ],
    accessNote: 'All team roles can view their organization summary.',
  },
  agents: {
    pageKey: 'agents',
    title: 'AI Assistants & Workflow Map',
    plainSummary:
      'Think of an Agent as a trained team assistant with clear steps it must follow. Here you inspect its visual step-by-step map, choose which tools it is allowed to use, and test it live.',
    highlights: [
      'Click any step in the Workflow Map to read or edit what happens at that stage.',
      'Turn individual tools on or off under "Allowed actions" so the AI only uses tools you trust.',
      'Use "Run a test request" at the bottom to try a question or action right now.',
    ],
    glossary: [
      {
        term: 'Safety step limit',
        meaning: 'Maximum number of steps the AI may take on one request so it can never get stuck in a loop.',
      },
      {
        term: 'Allowed tools (Allowlist)',
        meaning: 'Only the checked actions below can be used by this AI. Everything else is blocked automatically.',
      },
      {
        term: 'Needs approval',
        meaning: 'Whenever the AI picks this action, it pauses and sends it to the Human Approvals queue.',
      },
    ],
    accessNote: 'AI builders and Organization owners can edit assistants; Platform admins, Operators, and Auditors view read-only.',
  },
  prompts: {
    pageKey: 'prompts',
    title: 'AI Instructions & Version History',
    plainSummary:
      'Instructions (called prompts) tell your AI its job, tone, and safety rules. Every saved edit keeps a numbered history so you can compare two versions or roll back instantly.',
    highlights: [
      'Pick any assistant from the top-right dropdown to see all past instruction versions.',
      'Compare any two versions side-by-side to see exactly which lines were added or removed.',
      'Roll back to any earlier version with one click (and confirmation) if an update behaves unexpectedly.',
    ],
    glossary: [
      {
        term: 'System instructions',
        meaning: 'The core rulebook the AI reads before answering any user question.',
      },
      {
        term: 'Behavior change flag',
        meaning: 'A warning tag reminding your team that this edit changes how the AI acts or makes decisions.',
      },
      {
        term: 'Rollback / Activate',
        meaning: 'Makes an older saved version live immediately without deleting newer drafts.',
      },
    ],
    accessNote: 'AI builders and Organization owners can create or activate instruction versions.',
  },
  tools: {
    pageKey: 'tools',
    title: 'Action & Tool Directory',
    plainSummary:
      'Tools are specific actions an AI assistant can call—like checking an order status or opening a support ticket. Each tool defines what inputs it expects and whether a human must approve it first.',
    highlights: [
      'Review which tools are Read-Only (safe lookups) versus Makes Changes (requires sign-off).',
      'Use quick starter templates when creating a tool so you never have to write technical rules from scratch.',
      'Turn any tool off temporarily without breaking past history.',
    ],
    glossary: [
      {
        term: 'CRM / Business system',
        meaning: 'Connects to customer order lookups, support tickets, or internal records.',
      },
      {
        term: 'External app link (Webhook)',
        meaning: 'Sends signed updates to an approved outside web service (private/local network URLs are blocked for security).',
      },
      {
        term: 'Input rules (JSON format)',
        meaning: 'A strict checklist of fields the AI must fill in properly (for example, order number and amount) before the tool is allowed to run.',
      },
    ],
    accessNote: 'AI builders and Organization owners can register or disable tools; Operators and Auditors view read-only.',
  },
  knowledge: {
    pageKey: 'knowledge',
    title: 'Company Knowledge Library',
    plainSummary:
      'Upload policies, handbooks, or FAQs here. Your files are broken into searchable sections and kept strictly private inside your company workspace—no other organization can search them.',
    highlights: [
      'Use "Test knowledge search" to preview the exact snippets your AI will find for a question.',
      'Click any uploaded document name to inspect how it was split into readable chunks.',
      'Re-index a document anytime if you want it re-processed.',
    ],
    glossary: [
      {
        term: 'Chunks',
        meaning: 'Short, focused paragraphs split from your document so the AI finds exact answers fast.',
      },
      {
        term: 'Match score',
        meaning: 'How closely a paragraph matches your search question (higher means more relevant).',
      },
      {
        term: 'Tenant isolation',
        meaning: 'Your documents are locked to your company ID in the database and cannot leak across organizations.',
      },
    ],
    accessNote: 'AI builders and Organization owners can upload or re-index files; Operators and Auditors can search and read.',
  },
  executions: {
    pageKey: 'executions',
    title: 'Run History & Step-by-Step Replay',
    plainSummary:
      'Every time an AI assistant handles a request, AgentSphere records the full story—what documents it checked, what tools it asked for, how long each step took, and what it replied.',
    highlights: [
      'Filter runs by status (Needs approval, Completed, Failed) or search by keyword.',
      'Follow the visual Workflow Map highlights to see which steps finished or paused.',
      'Open "Technical details" inside any step only when you want to inspect raw data payloads.',
    ],
    glossary: [
      {
        term: 'Reference ID (Trace ID)',
        meaning: 'A unique tracking code you can copy when reviewing a run with support or compliance.',
      },
      {
        term: 'Needs approval',
        meaning: 'The AI completed thinking and paused safely before performing a sensitive write action.',
      },
    ],
    accessNote: 'All roles can inspect runs; Workflow operators, AI builders, and Owners can cancel active runs.',
  },
  approvals: {
    pageKey: 'approvals',
    title: 'Human Approvals Queue',
    plainSummary:
      'Sensitive AI actions never run behind your back. Whenever an assistant tries to modify data (like creating a ticket or issuing a credit), it pauses here so a human can review and approve or reject it.',
    highlights: [
      'Read the plain summary of what the AI wants to do and verify the values before deciding.',
      'Add an optional reviewer note so auditors know why you approved or rejected the request.',
      'Approving immediately runs the paused action and finishes the user reply.',
    ],
    glossary: [
      {
        term: 'Requested details',
        meaning: 'The exact order ID, reason, or dollar amount the AI proposed using.',
      },
      {
        term: 'Reviewer note',
        meaning: 'Saved permanently in the audit log alongside your name and timestamp.',
      },
    ],
    accessNote: 'Workflow operators (Tier 2) and Organization owners (Tier 4) approve or reject; Builders, Auditors, and Platform admins see read-only.',
  },
  usage: {
    pageKey: 'usage',
    title: 'Usage Limits & Cost Controls',
    plainSummary:
      'Prevent surprise AI bills or runaway traffic. Set hard daily/monthly caps here—the system blocks new runs automatically before your organization exceeds your limits.',
    highlights: [
      'Adjust daily usage cap, monthly usage cap, budget ceiling, and simultaneous run limit.',
      'Switch practice billing plans and recalculate monthly statements in simulation mode.',
      'Review past simulated monthly statements in the table on the right.',
    ],
    glossary: [
      {
        term: 'Simultaneous runs',
        meaning: 'Maximum number of AI tasks allowed to run at the exact same second.',
      },
      {
        term: 'Simulated billing',
        meaning: 'Practice invoicing calculated from your real usage counters with zero real charges.',
      },
    ],
    accessNote: 'Organization owners (Tier 4) manage team limits, plans, and simulated statements; all other roles—including Platform admins—view read-only.',
  },
  providers: {
    pageKey: 'providers',
    title: 'AI Models & Password Vault',
    plainSummary:
      'Check whether AI model engines are online and safely store third-party API keys. Keys are locked with bank-grade encryption immediately upon saving—nobody can read the full secret again.',
    highlights: [
      'Monitor live health badges for Primary, Fallback, and OpenAI-compatible AI gateways.',
      'Save or replace encrypted keys safely—only a short masked preview (like sk-d...9012) stays visible.',
      'Remove unused keys anytime with confirmation protection.',
    ],
    glossary: [
      {
        term: 'AES-256 Encryption',
        meaning: 'Locks your API key before writing it to the database so even database exports never reveal the secret.',
      },
      {
        term: 'Fallback engine',
        meaning: 'Backup AI engine that automatically takes over if the main model service has an outage.',
      },
    ],
    accessNote: 'Organization owners (Tier 4) manage encrypted keys; AI builders (Tier 3) view masked key presence; Operators, Auditors, and Platform admins are blocked from vault access.',
  },
  admin: {
    pageKey: 'admin',
    title: 'Organization Team, Roles & Security Log',
    plainSummary:
      'Control who belongs to your workspace, what each person is allowed to do, manage automation API keys, and inspect the unchangeable security audit log.',
    highlights: [
      'Review the Role Permissions Guide to see clearly what each role can and cannot touch.',
      'Invite teammates or update roles with strict safeguards (you cannot downgrade yourself or remove the last owner).',
      'Create automation API keys strictly capped to reading agents or running workflows—never admin rights.',
    ],
    glossary: [
      {
        term: 'Scoped API key',
        meaning: 'A machine password for scripts/integrations that only works inside this company and never gains admin permissions.',
      },
      {
        term: 'Immutable audit trail',
        meaning: 'Security log where records can only be added—never edited or deleted, even by administrators.',
      },
    ],
    accessNote: 'Organization owners (Tier 4) manage company roles (Tiers 1–4) & API keys; Auditors (Tier 1) review members & audit logs read-only; Platform admins (Tier 5) oversee platform workspaces without touching company secrets or keys.',
  },
};

export const ROLE_DASHBOARD_GUIDES: Record<UserRole, SectionGuideConfig> = {
  platform_admin: {
    pageKey: 'dashboard-platform-admin',
    title: 'Platform Governance Control Center',
    plainSummary:
      'You manage the entire multi-company platform. Create or suspend company workspaces and inspect read-only usage and security logs—while staying strictly blocked from customer secret keys, prompts, billing, and approvals.',
    highlights: [
      'Review every registered company workspace, plan tier, and active/suspended status at a glance.',
      'Open Organizations & Audit to provision a new company workspace or suspend one cleanly.',
      'All customer secrets, API keys, and workflow approvals stay isolated inside each organization owner workspace.',
    ],
    glossary: [
      { term: 'Multi-tenant isolation', meaning: 'Database security guarantees each organization can only read its own private data.' },
      { term: 'Zero customer ops override', meaning: 'Platform admins govern lifecycle and oversight without editing customer prompts or keys.' },
    ],
    accessNote: 'Tier 5 Platform Administrator view — workspace AI build tools, secret keys, and approvals are hidden.',
  },
  organization_owner: {
    pageKey: 'dashboard-organization-owner',
    title: 'Organization Owner Executive Overview',
    plainSummary:
      'Your command center for Northstar/Helios inside your company: track monthly AI usage and estimated spend, monitor active assistants, and act on paused approvals.',
    highlights: [
      'Check monthly AI tokens and simulated budget cap before adjusting billing plans.',
      'Jump directly into pending human approvals or team & API key settings.',
      'Open the Agent Builder or Usage & Billing anytime from top-right quick links.',
    ],
    glossary: [
      { term: 'Tokens', meaning: 'Small pieces of text processed by the AI. Roughly 1,000 tokens is about 750 words.' },
      { term: 'Practice budget cap', meaning: 'Simulated monthly ceiling shown on invoices and usage gauges—no real card is charged.' },
    ],
    accessNote: 'Tier 4 Organization Owner view — full control strictly inside your organization.',
  },
  ai_builder: {
    pageKey: 'dashboard-ai-builder',
    title: 'AI Engineering Studio',
    plainSummary:
      'Built strictly for designing, grounding, and testing AI assistants. Edit workflow maps, instruction versions, allowed tools, and private knowledge documents—without billing or team-admin clutter.',
    highlights: [
      'Open any assistant to inspect its visual workflow map or edit its live system instructions.',
      'Manage registered tools and indexed knowledge files before running sandbox tests.',
      'Sensitive write approvals and company billing remain safely separated with Operators and Owners.',
    ],
    glossary: [
      { term: 'Separation of duties', meaning: 'Builders design and test AI workflows, while Operators or Owners sign off on live sensitive actions.' },
      { term: 'Vector index', meaning: 'Searchable breakdown of your private company documents for grounded answers.' },
    ],
    accessNote: 'Tier 3 AI Builder view — focused on Agents, Prompts, Tools, Knowledge, Traces, and Providers.',
  },
  workflow_operator: {
    pageKey: 'dashboard-workflow-operator',
    title: 'Daily Operations & Approvals Desk',
    plainSummary:
      'Run approved AI assistants for everyday customer requests and decide paused sensitive tool actions right from one operational desk—without seeing prompt code, billing, or team admin.',
    highlights: [
      'Launch any active assistant directly using the Quick Run box below.',
      'Review paused sensitive requests (such as issuing refunds or creating tickets) in your Approvals Inbox.',
      'Open step-by-step Execution Traces to inspect why an assistant paused or failed.',
    ],
    glossary: [
      { term: 'Paused for sign-off', meaning: 'The AI halted safely before changing real records until you approve or reject.' },
      { term: 'Execution trace', meaning: 'Step-by-step timeline of every knowledge lookup, model step, and tool check.' },
    ],
    accessNote: 'Tier 2 Workflow Operator view — Operations Desk, Execution Traces, and Human Approvals only.',
  },
  auditor: {
    pageKey: 'dashboard-auditor',
    title: 'Compliance & Security Audit Overview',
    plainSummary:
      'Strict read-only compliance workspace. Review the unchangeable audit trail, execution traces, and organization usage without risk of triggering runs, editing prompts, or touching secret keys.',
    highlights: [
      'Inspect every recent sign-in, workflow execution, approval decision, and role change in the audit stream.',
      'Open any Execution Trace read-only to verify tool inputs and human approval records.',
      'All creation, deletion, workflow launch, and secret vault pages are blocked in this view.',
    ],
    glossary: [
      { term: 'Immutable audit log', meaning: 'Database-protected history where entries can never be edited or deleted.' },
      { term: 'Read-only isolation', meaning: 'Auditors can verify every action across the company with zero ability to alter state.' },
    ],
    accessNote: 'Tier 1 Auditor view — strict read-only Compliance Overview, Traces, Usage Review, and Audit Trail.',
  },
};
