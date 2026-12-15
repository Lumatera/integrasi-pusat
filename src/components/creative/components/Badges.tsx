'use client';

import React from 'react';
import { ActionPriority, AgeCohort, ConfidenceLevel, FunnelDiagnosisType } from '../types/dashboard';

export const ActionBadge: React.FC<{ priority: ActionPriority }> = ({ priority }) => {
  const styles: Record<ActionPriority, string> = {
    SCALE: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    OPTIMIZE: 'bg-zinc-100 text-zinc-700 border-zinc-200',
    TEST: 'bg-blue-50 text-blue-700 border-blue-200',
    STOP: 'bg-rose-50 text-rose-700 border-rose-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold border rounded-md tabular-nums-mono ${styles[priority]}`}
    >
      {priority}
    </span>
  );
};

export const ConfidenceBadge: React.FC<{ level: ConfidenceLevel }> = ({ level }) => {
  const styles: Record<ConfidenceLevel, string> = {
    'Data Kuat': 'bg-zinc-900 text-zinc-50 border-zinc-900',
    'Indikasi Awal': 'bg-amber-50 text-amber-800 border-amber-200',
    Hipotesis: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md ${styles[level]}`}
    >
      {level}
    </span>
  );
};

export const AgeCohortBadge: React.FC<{ cohort: AgeCohort; ageDays: number }> = ({
  cohort,
  ageDays,
}) => {
  const styles: Record<AgeCohort, string> = {
    new: 'bg-blue-50 text-blue-700 border-blue-200',
    maturing: 'bg-zinc-100 text-zinc-600 border-zinc-200',
    mature: 'bg-zinc-50 text-zinc-500 border-zinc-200/80',
  };

  const label = cohort === 'new' ? `Baru (${ageDays}h)` : `${ageDays} hari`;

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md tabular-nums-mono ${styles[cohort]}`}
    >
      {label}
    </span>
  );
};

export const DiagnosisPill: React.FC<{ type: FunnelDiagnosisType; label: string }> = ({
  type,
  label,
}) => {
  const styles: Record<FunnelDiagnosisType, string> = {
    winning_creative: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    remake_scale: 'bg-amber-50 text-amber-800 border-amber-200/80',
    ctr_bottleneck: 'bg-orange-50 text-orange-700 border-orange-200/80',
    cvr_bottleneck: 'bg-rose-50 text-rose-700 border-rose-200/80',
    early_signal: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    weak_overall: 'bg-rose-50 text-rose-700 border-rose-200/80',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium border rounded-md ${styles[type]}`}
    >
      {label}
    </span>
  );
};
