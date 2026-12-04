import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('AgentSphere Full-Stack Serverless E2E & Accessibility', () => {
  test('renders login, switches roles, interacts with workflow graph, runs execution, approves action, and passes axe audit', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /AI workflows with clear human control/i })).toBeVisible();

    // Check accessibility on login page and capture screenshot
    const loginAxe = await new AxeBuilder({ page }).analyze();
    expect(loginAxe.violations).toEqual([]);
    await page.screenshot({ path: '../evidence/screenshots/login.png', fullPage: true });

    // 1. One-click sign in as Organization owner
    await page.getByRole('button', { name: /Organization owner/i }).first().click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByText('Northstar Operations overview')).toBeVisible();
    await expect(page.getByText('Daily token usage')).toBeVisible();
    await expect(page.getByText('Support Triage Specialist').first()).toBeVisible();
    await expect(page.getByText('1 total configured')).toBeVisible();

    // Capture dashboard screenshot after data hydrates and verify brief quick-guide popup
    await expect(page.getByText('Quick guide')).toBeVisible();
    await page.getByRole('button', { name: 'Got it' }).click();
    await page.screenshot({ path: '../evidence/screenshots/dashboard.png', fullPage: true });

    // 2. Navigate to Agents & Workflow Map
    await page.getByRole('link', { name: 'Agents & Workflows' }).click();
    await page.waitForURL('**/agents');
    await expect(page.getByText('Workflow map', { exact: true })).toBeVisible();
    await expect(page.getByText('Support Triage Specialist').first()).toBeVisible();

    // Test "How this works" section guide modal opens & closes cleanly
    await page.getByRole('button', { name: /How this works/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Close guide/i }).first().click();

    // Click a node in the workflow graph and verify zoom controls
    await page.getByRole('button', { name: /Human Approval/i }).click();
    await page.screenshot({ path: '../evidence/screenshots/agents-workflow-graph.png', fullPage: true });
    await page.getByLabel('Zoom in').click();

    // 3. Run a workflow that triggers human approval pause
    const input = page.getByLabel('Workflow prompt input');
    await input.fill('Please open a $150 SLA credit ticket for order ORD-5501');
    await page.getByRole('button', { name: /Run workflow/i }).click();
    await page.waitForURL('**/executions?id=*');
    await expect(page.getByRole('heading', { name: 'Execution traces' })).toBeVisible();
    await expect(page.getByText('Step-by-step execution log')).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/execution-trace-paused.png', fullPage: true });

    // 4. Approve the paused tool call in Human Approvals (now protected by confirmation box!)
    await page.getByRole('link', { name: 'Human Approvals' }).click();
    await page.waitForURL('**/approvals');
    const approveBtn = page.getByRole('button', { name: /Approve & execute/i }).first();
    await expect(approveBtn).toBeVisible();
    await approveBtn.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: /Confirm & run action/i }).click();
    await expect(page.getByText('Approved').first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/approvals.png', fullPage: true });

    // 5. Check Knowledge Library search & upload UI
    await page.getByRole('link', { name: 'Knowledge Library' }).click();
    await page.waitForURL('**/knowledge');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('Northstar Return & SLA Policy').first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/knowledge.png', fullPage: true });

    // 6. Check Usage & Billing simulation + Invoice Receipt modal
    await page.getByRole('link', { name: 'Usage & Billing' }).click();
    await page.waitForURL('**/usage');
    await expect(page.getByRole('heading', { name: 'Billing simulation', exact: true })).toBeVisible();
    await expect(page.getByText('Plans & practice pricing')).toBeVisible();
    await page.getByRole('button', { name: 'View' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close invoice receipt' }).click();

    // 7. Check Organization, Roles & Audit Log + Axe accessibility check
    await page.getByRole('link', { name: 'Organization & Roles' }).click();
    await page.waitForURL('**/admin');
    await expect(page.getByText('Immutable audit trail')).toBeVisible();
    await expect(page.getByText('Marcus Chen')).toBeVisible();
    await expect(page.getByText('auth.login').first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/admin-roles-audit.png', fullPage: true });

    const adminAxe = await new AxeBuilder({ page }).analyze();
    expect(adminAxe.violations).toEqual([]);

    // 8. Check Prompt Versions, Tools, Providers, and OpenAPI docs
    await page.getByRole('link', { name: 'Prompt Versions' }).click();
    await page.waitForURL('**/prompts');
    await expect(page.getByRole('heading', { name: 'Strict policy + approval guardrail' })).toBeVisible();

    await page.getByRole('link', { name: 'Tool Registry' }).click();
    await page.waitForURL('**/tools');
    await expect(page.getByText('create_support_ticket')).toBeVisible();

    await page.getByRole('link', { name: 'Providers & Safety' }).click();
    await page.waitForURL('**/providers');
    await expect(page.getByText('mock-primary').first()).toBeVisible();

    const apiDocsRes = await page.request.get('/api/docs');
    expect(apiDocsRes.status()).toBe(200);
    const pyHealthRes = await page.request.get('http://127.0.0.1:8000/health');
    expect(pyHealthRes.status()).toBe(200);

    // 9. Sign out and verify AI Builder (Tier 3) Engineering Studio
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /AI builder/i }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'AI engineering studio' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Usage & Billing' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Human Approvals' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Organization & Roles' })).toHaveCount(0);
    if (await page.getByRole('button', { name: 'Got it' }).isVisible()) {
      await page.getByRole('button', { name: 'Got it' }).click();
    }
    await expect(page.getByText('Support Triage Specialist').first()).toBeVisible();
    await expect(page.getByText('3', { exact: true }).first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/role-ai-builder.png', fullPage: true });

    // 10. Sign out and verify Workflow Operator (Tier 2) Operations & Approvals Desk
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /Workflow operator/i }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'Daily operations & approvals desk' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Prompt Versions' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Tool Registry' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Providers & Safety' })).toHaveCount(0);
    if (await page.getByRole('button', { name: 'Got it' }).isVisible()) {
      await page.getByRole('button', { name: 'Got it' }).click();
    }
    await expect(page.locator('#op-agent')).toContainText('Support Triage Specialist');
    await expect(page.getByText('174 tokens').first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/role-workflow-operator.png', fullPage: true });

    // 11. Sign out and verify Auditor role view (Tier 1 strictly read-only)
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /^Auditor /i }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'Compliance & audit overview' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Providers & Safety' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Agents & Workflows' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Human Approvals' })).toHaveCount(0);
    if (await page.getByRole('button', { name: 'Got it' }).isVisible()) {
      await page.getByRole('button', { name: 'Got it' }).click();
    }
    await expect(page.getByText('tokens consumed')).toBeVisible();
    await expect(page.getByText('Support Triage Specialist').first()).toBeVisible();
    await page.screenshot({ path: '../evidence/screenshots/role-auditor.png', fullPage: true });
    await page.getByRole('link', { name: 'Organization & Roles' }).click();
    await page.waitForURL('**/admin');
    await expect(page.getByText('Role permissions & boundaries guide')).toBeVisible();
    await expect(page.getByRole('button', { name: /Create key/i })).toHaveCount(0);

    // 12. Sign out and verify Platform Admin (Tier 5) Platform Control Center
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
    await page.getByRole('button', { name: /Platform administrator/i }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'Platform control center' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Providers & Safety' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Agents & Workflows' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Human Approvals' })).toHaveCount(0);
    if (await page.getByRole('button', { name: 'Got it' }).isVisible()) {
      await page.getByRole('button', { name: 'Got it' }).click();
    }
    await page.screenshot({ path: '../evidence/screenshots/role-platform-admin.png', fullPage: true });
    await page.getByRole('link', { name: 'Organization & Roles' }).click();
    await page.waitForURL('**/admin');
    await expect(page.getByText('Platform organizations (Platform administrator)')).toBeVisible();
    await expect(page.getByRole('button', { name: /Create key/i })).toHaveCount(0);
  });
});
