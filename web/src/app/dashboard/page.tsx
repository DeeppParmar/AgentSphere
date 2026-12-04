'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import {
  AiBuilderDashboard,
  AuditorDashboard,
  OwnerDashboard,
  PlatformAdminDashboard,
  WorkflowOperatorDashboard,
} from '@/components/RoleDashboards';
import { useAuth } from '@/lib/auth';

function RoleDashboardContent() {
  const { user } = useAuth();

  if (!user) return null;

  switch (user.role) {
    case 'platform_admin':
      return <PlatformAdminDashboard />;
    case 'ai_builder':
      return <AiBuilderDashboard />;
    case 'workflow_operator':
      return <WorkflowOperatorDashboard />;
    case 'auditor':
      return <AuditorDashboard />;
    case 'organization_owner':
    default:
      return <OwnerDashboard />;
  }
}

export default function DashboardPage() {
  return (
    <AppShell>
      <RoleDashboardContent />
    </AppShell>
  );
}
