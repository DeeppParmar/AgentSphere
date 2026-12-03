import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WorkflowGraph, type WorkflowDefinition } from './WorkflowGraph';

const sampleDef: WorkflowDefinition = {
  nodes: [
    { id: 'n1', type: 'trigger', label: 'Start Request', summary: 'Receives input', x: 0, y: 0 },
    { id: 'n2', type: 'knowledge_retrieval', label: 'Search Docs', summary: 'Finds tenant chunks', x: 0, y: 0 },
    { id: 'n3', type: 'approval_gate', label: 'Human Approval', summary: 'Pauses writes', x: 0, y: 0 },
  ],
  edges: [
    { id: 'e1', source: 'n1', target: 'n2', label: 'Input' },
    { id: 'e2', source: 'n2', target: 'n3', label: 'Context' },
  ],
};

describe('WorkflowGraph', () => {
  it('renders workflow steps cleanly and triggers selection', () => {
    const onSelect = vi.fn();
    render(<WorkflowGraph definition={sampleDef} onSelectNode={onSelect} />);

    expect(screen.getByText('Workflow map')).toBeDefined();
    expect(screen.getByText('Start Request')).toBeDefined();
    expect(screen.getByText('Search Docs')).toBeDefined();
    expect(screen.getByText('Human Approval')).toBeDefined();

    fireEvent.click(screen.getByText('Human Approval'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].id).toBe('n3');
  });

  it('allows zooming controls without layout crashes', () => {
    render(<WorkflowGraph definition={sampleDef} readOnly />);
    expect(screen.getByText('100%')).toBeDefined();
    fireEvent.click(screen.getByLabelText('Zoom in'));
    expect(screen.getByText('110%')).toBeDefined();
  });
});
