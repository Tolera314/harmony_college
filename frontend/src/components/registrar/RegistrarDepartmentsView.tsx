'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { GESTURE, DURATION, EASE } from '@/src/lib/motion';
import {
  Building2, Plus, Users, BookOpen, GraduationCap, UserCog,
  Pencil, UserCheck, UserX, Power, X, Loader2, Search, ChevronDown, ChevronUp,
  LayoutGrid, List,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ErrorState } from '../ui/States';
import {
  departmentMgmtApi,
  type DepartmentCard,
  type DepartmentBranch,
  type EligibleHod,
} from '../../lib/registrarApi';

// ─────────────────────────────────────────────────────────────────────────────
// Create / Edit Department Panel
// ─────────────────────────────────────────────────────────────────────────────

interface DeptFormProps {
  initial?: DepartmentCard | null;
  onSave: (data: { name: string; code: string; description?: string }) => Promise<void>;
  onClose: () => void;
  saving: boolean;
}

const DeptForm: React.FC<DeptFormProps> = ({ initial, onSave, onClose, saving }) => {
  const [name, setName] = useState(initial?.name ?? '');
  const [code, setCode] = useState(initial?.code ?? '');
  const [desc, setDesc] = useState(initial?.description ?? '');
  const [err,  setErr]  = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!name.trim() || !code.trim()) { setErr('Name and Code are required.'); return; }
    await onSave({ name: name.trim(), code: code.trim().toUpperCase(), description: desc.trim() || undefined });
  };

  const field = 'w-full px-3.5 py-2.5 rounded-xl border border-(--border-default) bg-(--bg-modal) text-(--text-primary) text-sm font-sans focus:outline-none focus:border-(--brand-gold) focus:ring-2 focus:ring-(--brand-gold)/20 transition-all placeholder:text-(--text-faint)';

  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full">
      <div className="flex items-center justify-between p-6 border-b border-(--border-default)">
        <h2 className="font-serif text-xl font-bold text-(--text-primary)">{initial ? 'Edit Department' : 'New Department'}</h2>
        <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted) transition-colors"><X className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {err && <p className="text-xs text-(--status-danger) bg-(--status-danger-bg) border border-(--status-danger)/20 rounded-xl px-3 py-2">{err}</p>}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">Department Name *</label>
          <input className={field} placeholder="e.g. Graphic Design" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">Department Code *</label>
          <input className={field} placeholder="e.g. DES" value={code} onChange={e => setCode(e.target.value)} maxLength={20} />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">Description</label>
          <textarea rows={3} className={field} placeholder="Brief description of this department..." value={desc} onChange={e => setDesc(e.target.value)} />
        </div>
      </div>
      <div className="p-6 border-t border-(--border-default) flex gap-3">
        <Button variant="ghost" type="button" onClick={onClose} className="flex-1">Cancel</Button>
        <Button variant="primary" type="submit" disabled={saving} className="flex-1">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : initial ? 'Save Changes' : 'Create Department'}
        </Button>
      </div>
    </form>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Assign HOD Panel
// ─────────────────────────────────────────────────────────────────────────────

interface AssignHodPanelProps {
  dept: DepartmentCard;
  eligible: EligibleHod[];
  onAssign: (userId: string) => Promise<void>;
  onRemove: () => Promise<void>;
  onClose: () => void;
  saving: boolean;
}

const AssignHodPanel: React.FC<AssignHodPanelProps> = ({ dept, eligible, onAssign, onRemove, onClose, saving }) => {
  const [selected, setSelected] = useState('');
  const [search,   setSearch]   = useState('');

  const currentHod = dept.assignedHod;
  const filtered = eligible.filter(e => {
    const q = search.toLowerCase();
    return !q || e.user.fullName.toLowerCase().includes(q) || e.employeeId.toLowerCase().includes(q);
  });

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-6 border-b border-(--border-default)">
        <div>
          <h2 className="font-serif text-xl font-bold text-(--text-primary)">Assign HOD</h2>
          <p className="font-sans text-sm text-(--text-secondary) mt-0.5">{dept.name}</p>
          <p className="font-sans text-[11px] text-(--text-faint) mt-0.5">
            The HOD manages both TVET and Short Program branches of this department.
          </p>
        </div>
        <button onClick={onClose} className="p-2 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted) transition-colors"><X className="w-5 h-5" /></button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {/* Current HOD */}
        {currentHod ? (
          <div className="p-4 rounded-xl border border-(--status-success)/20 bg-(--status-success-bg) flex items-center justify-between">
            <div>
              <p className="font-sans text-xs font-semibold text-(--status-success)">Current HOD</p>
              <p className="font-sans text-sm font-bold text-(--text-primary) mt-0.5">{currentHod.name}</p>
              <p className="font-mono text-xs text-(--text-faint)">{currentHod.employeeId} · {currentHod.title}</p>
            </div>
            <Button variant="ghost" size="sm" icon={<UserX className="w-3.5 h-3.5" />} disabled={saving} onClick={onRemove}>Remove</Button>
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-(--border-subtle) bg-(--hover-overlay)">
            <p className="font-sans text-sm text-(--text-faint) italic">No HOD currently assigned to this department.</p>
          </div>
        )}

        {/* Search eligible */}
        <div className="space-y-3">
          <label className="text-xs font-semibold text-(--text-secondary) uppercase tracking-wide">Select New HOD</label>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-(--text-faint)" />
            <input
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-(--border-default) bg-(--bg-modal) text-(--text-primary) text-sm font-sans focus:outline-none focus:border-(--brand-gold) focus:ring-2 focus:ring-(--brand-gold)/20 transition-all placeholder:text-(--text-faint)"
              placeholder="Search by name or employee ID..."
              value={search} onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="font-sans text-sm text-(--text-faint) text-center py-4">No eligible instructors found.</p>
            ) : filtered.map(i => (
              <button
                key={i.userId}
                onClick={() => setSelected(i.userId)}
                className={`w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-all ${selected === i.userId ? 'border-(--brand-gold) bg-(--accent-gold-subtle)' : 'border-(--border-subtle) hover:border-(--border-default) hover:bg-(--hover-overlay)'}`}
              >
                <div className="w-9 h-9 rounded-xl bg-(--hover-overlay) border border-(--border-default) flex items-center justify-center font-serif font-bold text-(--text-secondary) shrink-0">
                  {i.user.fullName.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-sans text-sm font-semibold text-(--text-primary) truncate">{i.user.fullName}</p>
                  <p className="font-mono text-xs text-(--text-faint)">{i.employeeId} · {i.title}</p>
                  {i.department && <p className="font-sans text-[10px] text-(--text-faint)">{i.department.name}</p>}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-6 border-t border-(--border-default) flex gap-3">
        <Button variant="ghost" type="button" onClick={onClose} className="flex-1">Cancel</Button>
        <Button variant="primary" disabled={!selected || saving} className="flex-1" onClick={() => onAssign(selected)}>
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Assign HOD'}
        </Button>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Branch Row — shows TVET or SP sub-section inside a parent card
// ─────────────────────────────────────────────────────────────────────────────

const BranchRow: React.FC<{ branch: DepartmentBranch }> = ({ branch }) => {
  const isTvet = branch.programType === 'TVET';
  return (
    <div className="flex items-start gap-3 px-3.5 py-3 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
      <div className={`mt-0.5 px-2 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0 ${
        isTvet
          ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
          : 'bg-purple-500/10 text-purple-400 border border-purple-500/20'
      }`}>
        {isTvet ? 'TVET' : 'SP'}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-mono text-xs font-bold text-(--brand-gold) bg-(--accent-gold-subtle) px-1.5 py-0.5 rounded-md">{branch.code}</span>
          {!branch.isActive && <Badge variant="glass" className="text-[10px]">Inactive</Badge>}
        </div>
        <div className="flex gap-3 mt-1.5 flex-wrap">
          {[
            { label: `${branch._count.studentRecords} students` },
            { label: `${branch._count.courses} courses` },
            { label: `${branch._count.programs} programs` },
          ].map(s => (
            <span key={s.label} className="font-sans text-[10px] text-(--text-faint)">{s.label}</span>
          ))}
        </div>
        {branch.programs.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {branch.programs.slice(0, 3).map(p => (
              <span key={p.id} className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${p.isActive ? 'bg-(--accent-gold-subtle) text-(--brand-gold)' : 'bg-(--hover-overlay) text-(--text-faint)'}`}>
                {p.code}
              </span>
            ))}
            {branch.programs.length > 3 && (
              <span className="font-sans text-[10px] text-(--text-faint) self-center">+{branch.programs.length - 3}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Department Row (compact table-like view)
// ─────────────────────────────────────────────────────────────────────────────

interface DeptRowProps {
  dept: DepartmentCard;
  onEdit: () => void;
  onAssignHod: () => void;
  onToggle: () => void;
}

const iconBtn = 'p-1.5 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted) hover:text-(--text-primary) transition-colors';

const DeptRow: React.FC<DeptRowProps> = ({ dept, onEdit, onAssignHod, onToggle }) => {
  const hod = dept.assignedHod;
  const hasBranches = dept.branches.length > 0;

  return (
    <motion.div
      whileHover={GESTURE.cardHover}
      className={`bg-(--hover-overlay) border border-(--border-default) rounded-2xl px-4 py-3 flex items-center gap-4 transition-all ${dept.isActive ? '' : 'opacity-70'}`}
    >
      {/* Identity — same as the card */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="relative shrink-0">
          <div className="w-11 h-11 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold)">
            <Building2 className="w-5 h-5" />
          </div>
          <span
            title={dept.isActive ? 'Active' : 'Inactive'}
            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-(--bg-base) ${dept.isActive ? 'bg-(--status-success)' : 'bg-(--active-overlay)'}`}
          />
        </div>
        <div className="min-w-0">
          <p className="font-serif text-sm font-bold text-(--text-primary) truncate" title={dept.name}>{dept.name}</p>
          <div className="flex items-center gap-1 mt-1 flex-wrap">
            <Badge variant="gold" className="text-[10px]">{dept.code}</Badge>
            <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">TVET</span>
            {hasBranches && (
              <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20">SP</span>
            )}
            {!dept.isActive && <Badge variant="glass" className="text-[10px]">Inactive</Badge>}
          </div>
        </div>
      </div>

      {/* Stats — same boxes as the card */}
      <div className="hidden lg:grid grid-cols-4 gap-1.5 shrink-0 w-[260px]">
        {[
          { icon: <GraduationCap className="w-3 h-3" />, value: dept._count.studentRecords, label: 'Students' },
          { icon: <BookOpen className="w-3 h-3" />,      value: dept._count.courses,        label: 'Courses' },
          { icon: <UserCog className="w-3 h-3" />,       value: dept._count.instructors,    label: 'Staff' },
          { icon: <Users className="w-3 h-3" />,         value: dept._count.programs,       label: 'Programs' },
        ].map(s => (
          <div key={s.label} className="text-center rounded-lg py-1.5 border border-(--border-subtle)" title={s.label}>
            <p className="font-mono text-sm font-bold text-(--text-primary) leading-tight">{s.value}</p>
            <p className="flex items-center justify-center gap-0.5 font-sans text-[9px] text-(--text-faint)">{s.icon}{s.label}</p>
          </div>
        ))}
      </div>

      {/* HOD */}
      <div className="hidden md:flex items-center shrink-0 w-[170px] min-w-0">
        {hod ? (
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-(--status-success-bg) border border-(--status-success)/20 flex items-center justify-center text-(--status-success) font-bold text-[11px] font-serif shrink-0">
              {hod.name.charAt(0)}
            </div>
            <p className="font-sans text-xs text-(--text-secondary) truncate" title={`${hod.name} · ${hod.employeeId} · manages TVET & SP`}>
              <span className="font-semibold text-(--text-primary)">{hod.name}</span>
              <span className="font-mono text-[10px] text-(--text-faint)"> · HOD</span>
            </p>
          </div>
        ) : (
          <button onClick={onAssignHod} className="flex items-center gap-2 text-left group">
            <div className="w-6 h-6 rounded-md bg-(--status-danger-bg) flex items-center justify-center text-(--status-danger) shrink-0">
              <UserX className="w-3.5 h-3.5" />
            </div>
            <p className="font-sans text-xs font-semibold text-(--status-danger) group-hover:underline">No HOD assigned</p>
          </button>
        )}
      </div>

      {/* Actions — same icon buttons as the card */}
      <div className="flex items-center gap-1 shrink-0 pl-3 border-l border-(--border-subtle)">
        <button onClick={onEdit} className={iconBtn} aria-label="Edit department" title="Edit">
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button onClick={onAssignHod} className={iconBtn} aria-label={hod ? 'Change HOD' : 'Assign HOD'} title={hod ? 'Change HOD' : 'Assign HOD'}>
          <UserCheck className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onToggle}
          aria-label={dept.isActive ? 'Disable department' : 'Enable department'}
          title={dept.isActive ? 'Disable' : 'Enable'}
          className={`p-1.5 rounded-lg transition-colors text-(--text-muted) ${dept.isActive ? 'hover:bg-(--status-danger-bg) hover:text-(--status-danger)' : 'hover:bg-(--status-success-bg) hover:text-(--status-success)'}`}
        >
          <Power className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Department Card
// ─────────────────────────────────────────────────────────────────────────────

interface DeptCardProps {
  dept: DepartmentCard;
  onEdit: () => void;
  onAssignHod: () => void;
  onToggle: () => void;
}

const DeptCard: React.FC<DeptCardProps> = ({ dept, onEdit, onAssignHod, onToggle }) => {
  const [branchesOpen, setBranchesOpen] = useState(false);
  const hod = dept.assignedHod;
  const hasBranches = dept.branches.length > 0;

  return (
    <motion.div
      whileHover={GESTURE.cardHover}
      className={`h-full bg-(--hover-overlay) border border-(--border-default) rounded-2xl p-4 flex flex-col gap-3 transition-all ${dept.isActive ? '' : 'opacity-70'}`}
    >
      {/* Identity — same layout as the Faculty card */}
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <div className="w-11 h-11 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold)">
            <Building2 className="w-5 h-5" />
          </div>
          <span
            title={dept.isActive ? 'Active' : 'Inactive'}
            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-(--bg-base) ${dept.isActive ? 'bg-(--status-success)' : 'bg-(--active-overlay)'}`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-serif text-sm font-bold text-(--text-primary) truncate" title={dept.name}>{dept.name}</p>
          <div className="flex items-center gap-1 mt-1 flex-wrap">
            <Badge variant="gold" className="text-[10px]">{dept.code}</Badge>
            <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">TVET</span>
            {hasBranches && (
              <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20">SP</span>
            )}
            {!dept.isActive && <Badge variant="glass" className="text-[10px]">Inactive</Badge>}
          </div>
        </div>
      </div>

      {dept.description && (
        <p className="font-sans text-xs text-(--text-muted) line-clamp-2" title={dept.description}>{dept.description}</p>
      )}

      {/* Stats */}
      <div className="grid grid-cols-4 gap-1.5">
        {[
          { icon: <GraduationCap className="w-3 h-3" />, value: dept._count.studentRecords, label: 'Students' },
          { icon: <BookOpen className="w-3 h-3" />,      value: dept._count.courses,        label: 'Courses' },
          { icon: <UserCog className="w-3 h-3" />,       value: dept._count.instructors,    label: 'Staff' },
          { icon: <Users className="w-3 h-3" />,         value: dept._count.programs,       label: 'Programs' },
        ].map(s => (
          <div key={s.label} className="text-center rounded-lg py-1.5 border border-(--border-subtle)" title={s.label}>
            <p className="font-mono text-sm font-bold text-(--text-primary) leading-tight">{s.value}</p>
            <p className="flex items-center justify-center gap-0.5 font-sans text-[9px] text-(--text-faint)">{s.icon}{s.label}</p>
          </div>
        ))}
      </div>

      {/* HOD */}
      {hod ? (
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-(--status-success-bg) border border-(--status-success)/20 flex items-center justify-center text-(--status-success) font-bold text-[11px] font-serif shrink-0">
            {hod.name.charAt(0)}
          </div>
          <p className="font-sans text-xs text-(--text-secondary) truncate" title={`${hod.name} · ${hod.employeeId} · manages TVET & SP`}>
            <span className="font-semibold text-(--text-primary)">{hod.name}</span>
            <span className="font-mono text-[10px] text-(--text-faint)"> · HOD</span>
          </p>
        </div>
      ) : (
        <button onClick={onAssignHod} className="flex items-center gap-2 text-left group">
          <div className="w-6 h-6 rounded-md bg-(--status-danger-bg) flex items-center justify-center text-(--status-danger) shrink-0">
            <UserX className="w-3.5 h-3.5" />
          </div>
          <p className="font-sans text-xs font-semibold text-(--status-danger) group-hover:underline">No HOD assigned</p>
        </button>
      )}

      {/* Programs (single-branch departments) */}
      {dept.programs.length > 0 && !hasBranches && (
        <div className="flex flex-wrap gap-1">
          {dept.programs.slice(0, 4).map(p => (
            <span key={p.id} className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${p.isActive ? 'bg-(--accent-gold-subtle) text-(--brand-gold)' : 'bg-(--hover-overlay) text-(--text-faint)'}`}>
              {p.code}
            </span>
          ))}
          {dept.programs.length > 4 && (
            <span className="font-sans text-[10px] text-(--text-faint) self-center">+{dept.programs.length - 4}</span>
          )}
        </div>
      )}

      {/* TVET + SP branches */}
      {hasBranches && (
        <div className="space-y-2">
          <button
            onClick={() => setBranchesOpen(v => !v)}
            className="w-full flex items-center justify-between font-mono text-[10px] uppercase tracking-wide text-(--text-faint) hover:text-(--text-primary) transition-colors"
          >
            <span>Branches · TVET + SP</span>
            {branchesOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <AnimatePresence initial={false}>
            {branchesOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden space-y-2"
              >
                {/* TVET (parent itself) */}
                <BranchRow branch={{
                  id: dept.id, name: dept.name, code: dept.code,
                  programType: 'TVET', description: dept.description, isActive: dept.isActive,
                  programs: dept.programs,
                  _count: {
                    studentRecords: dept._count.studentRecords - dept.branches.reduce((s, b) => s + b._count.studentRecords, 0),
                    courses:        dept._count.courses        - dept.branches.reduce((s, b) => s + b._count.courses, 0),
                    instructors:    dept._count.instructors    - dept.branches.reduce((s, b) => s + b._count.instructors, 0),
                    programs:       dept._count.programs       - dept.branches.reduce((s, b) => s + b._count.programs, 0),
                  },
                }} />
                {/* SP children */}
                {dept.branches.map(branch => (
                  <BranchRow key={branch.id} branch={branch} />
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Footer: same icon actions as the Faculty card */}
      <div className="mt-auto pt-2 flex items-center justify-between border-t border-(--border-subtle)">
        <span className="font-mono text-[10px] text-(--text-faint)">
          {dept.branches.length + 1} branch{dept.branches.length ? 'es' : ''}
        </span>
        <div className="flex items-center gap-1">
          <button onClick={onEdit} className={iconBtn} aria-label="Edit department" title="Edit">
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button onClick={onAssignHod} className={iconBtn} aria-label={hod ? 'Change HOD' : 'Assign HOD'} title={hod ? 'Change HOD' : 'Assign HOD'}>
            <UserCheck className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onToggle}
            aria-label={dept.isActive ? 'Disable department' : 'Enable department'}
            title={dept.isActive ? 'Disable' : 'Enable'}
            className={`p-1.5 rounded-lg transition-colors text-(--text-muted) ${dept.isActive ? 'hover:bg-(--status-danger-bg) hover:text-(--status-danger)' : 'hover:bg-(--status-success-bg) hover:text-(--status-success)'}`}
          >
            <Power className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </motion.div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main View
// ─────────────────────────────────────────────────────────────────────────────

type Panel = 'create' | { kind: 'edit'; dept: DepartmentCard } | { kind: 'hod'; dept: DepartmentCard };

export const RegistrarDepartmentsView: React.FC<{ programType?: 'TVET' | 'SHORT_PROGRAM' }> = () => {
  // Note: programType prop ignored - Department Management shows all departments
  // because each HOD manages both TVET and Short Program for their department
  const [departments, setDepartments] = useState<DepartmentCard[]>([]);
  const [eligible,    setEligible]    = useState<EligibleHod[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState<string | null>(null);
  const [panel,       setPanel]       = useState<Panel | null>(null);
  const [saving,      setSaving]      = useState(false);
  const [search,      setSearch]      = useState('');
  const [viewMode,    setViewMode]    = useState<'cards' | 'rows'>('cards');

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      // Don't pass programType - fetch all departments
      const [depts, hods] = await Promise.all([departmentMgmtApi.list(), departmentMgmtApi.getEligibleHods()]);
      setDepartments(depts);
      setEligible(hods);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load departments'); }
    finally { setLoading(false); }
  }, []); // Remove programType from dependencies

  useEffect(() => { load(); }, [load]);

  const handleCreateOrUpdate = async (data: { name: string; code: string; description?: string }) => {
    setSaving(true);
    try {
      if (panel === 'create') {
        const created = await departmentMgmtApi.create(data);
        setDepartments(prev => [created, ...prev]);
      } else if (panel && typeof panel === 'object' && panel.kind === 'edit') {
        const updated = await departmentMgmtApi.update(panel.dept.id, data);
        setDepartments(prev => prev.map(d => d.id === updated.id ? { ...d, ...updated } : d));
      }
      setPanel(null);
    } catch (e) { alert(e instanceof Error ? e.message : 'Save failed'); }
    finally { setSaving(false); }
  };

  const handleToggleStatus = async (dept: DepartmentCard) => {
    try {
      const updated = await departmentMgmtApi.update(dept.id, { isActive: !dept.isActive });
      setDepartments(prev => prev.map(d => d.id === updated.id ? { ...d, isActive: updated.isActive } : d));
    } catch (e) { alert(e instanceof Error ? e.message : 'Toggle failed'); }
  };

  const handleAssignHod = async (userId: string) => {
    if (!panel || typeof panel !== 'object' || panel.kind !== 'hod') return;
    setSaving(true);
    try {
      await departmentMgmtApi.assignHod(panel.dept.id, userId);
      const [depts, hods] = await Promise.all([departmentMgmtApi.list(), departmentMgmtApi.getEligibleHods()]);
      setDepartments(depts);
      setEligible(hods);
      setPanel(null);
    } catch (e) { alert(e instanceof Error ? e.message : 'HOD assignment failed'); }
    finally { setSaving(false); }
  };

  const handleRemoveHod = async () => {
    if (!panel || typeof panel !== 'object' || panel.kind !== 'hod') return;
    setSaving(true);
    try {
      await departmentMgmtApi.removeHod((panel as any).dept.id);
      const [depts, hods] = await Promise.all([departmentMgmtApi.list(), departmentMgmtApi.getEligibleHods()]);
      setDepartments(depts);
      setEligible(hods);
      setPanel(null);
    } catch (e) { alert(e instanceof Error ? e.message : 'HOD removal failed'); }
    finally { setSaving(false); }
  };

  if (error) return <ErrorState variant="generic" title="Departments unavailable" description={error} onRetry={load} />;

  const filtered = departments.filter(d => {
    const q = search.toLowerCase();
    return !q || d.name.toLowerCase().includes(q) || d.code.toLowerCase().includes(q);
  });

  const activeCount = departments.filter(d => d.isActive).length;
  const withHod     = departments.filter(d => !!d.assignedHod).length;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...DURATION.medium, ...EASE.out }} className="space-y-6 pb-16">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-serif text-2xl font-bold text-(--text-primary)">Department Management</h1>
          <p className="font-sans text-sm text-(--text-secondary) mt-1">
            Each department has one HOD managing both TVET and Short Program branches.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* View Mode Toggle */}
          <div className="flex items-center gap-1 p-1 bg-(--hover-overlay) rounded-xl border border-(--border-default)">
            <button
              onClick={() => setViewMode('cards')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                viewMode === 'cards'
                  ? 'bg-(--brand-gold) text-(--text-inverse) font-semibold shadow-sm'
                  : 'text-(--text-muted) hover:text-(--text-primary)'
              }`}
              title="Card View"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="text-xs font-sans hidden sm:inline">Cards</span>
            </button>
            <button
              onClick={() => setViewMode('rows')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                viewMode === 'rows'
                  ? 'bg-(--brand-gold) text-(--text-inverse) font-semibold shadow-sm'
                  : 'text-(--text-muted) hover:text-(--text-primary)'
              }`}
              title="Row View"
            >
              <List className="w-4 h-4" />
              <span className="text-xs font-sans hidden sm:inline">Rows</span>
            </button>
          </div>
          <Button variant="primary" icon={<Plus className="w-4 h-4" />} onClick={() => setPanel('create')}>New Department</Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Departments', value: departments.length,                                color: 'text-(--brand-gold)' },
          { label: 'Active',            value: activeCount,                                       color: 'text-(--status-success)' },
          { label: 'With HOD',          value: withHod,                                           color: 'text-(--status-info)' },
          { label: 'No HOD Assigned',   value: departments.length - withHod,                      color: departments.length - withHod > 0 ? 'text-(--status-danger)' : 'text-(--text-muted)' },
        ].map(s => (
          <Card key={s.label} hoverable={false} className="p-4">
            <p className={`font-mono text-2xl font-bold ${s.color}`}>{s.value}</p>
            <p className="font-sans text-xs text-(--text-faint) mt-0.5">{s.label}</p>
          </Card>
        ))}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-(--text-faint)" />
        <input
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-(--border-default) bg-(--bg-modal) text-(--text-primary) text-sm font-sans focus:outline-none focus:border-(--brand-gold) focus:ring-2 focus:ring-(--brand-gold)/20 transition-all placeholder:text-(--text-faint)"
          placeholder="Search departments..."
          value={search} onChange={e => setSearch(e.target.value)}
        />
      </div>

      {/* Cards Grid or Rows List */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="bg-(--hover-overlay) border border-(--border-default) rounded-2xl p-4 space-y-3 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-(--hover-overlay) shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-(--hover-overlay) rounded w-3/4" />
                  <div className="h-2 bg-(--hover-overlay) rounded w-1/2" />
                </div>
              </div>
              <div className="h-10 bg-(--hover-overlay) rounded-lg" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card hoverable={false} className="py-16 text-center">
          <Building2 className="w-10 h-10 text-(--text-faint) mx-auto mb-3" />
          <p className="font-sans text-sm text-(--text-secondary)">{search ? 'No departments match your search.' : 'No departments yet. Create the first one.'}</p>
          {!search && <Button variant="primary" size="sm" className="mt-4" onClick={() => setPanel('create')}>Create Department</Button>}
        </Card>
      ) : (
        <motion.div
          key={viewMode}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
        >
          {viewMode === 'cards' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filtered.map(dept => (
                <DeptCard
                  key={dept.id}
                  dept={dept}
                  onEdit={() => setPanel({ kind: 'edit', dept })}
                  onAssignHod={() => setPanel({ kind: 'hod', dept })}
                  onToggle={() => handleToggleStatus(dept)}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map(dept => (
                <DeptRow
                  key={dept.id}
                  dept={dept}
                  onEdit={() => setPanel({ kind: 'edit', dept })}
                  onAssignHod={() => setPanel({ kind: 'hod', dept })}
                  onToggle={() => handleToggleStatus(dept)}
                />
              ))}
            </div>
          )}
        </motion.div>
      )}

      {/* Slide Panels */}
      <AnimatePresence>
        {panel && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs"
              onClick={() => !saving && setPanel(null)}
            />
            <motion.div
              initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              className="fixed top-0 right-0 bottom-0 z-50 w-full max-w-md bg-(--bg-modal) border-l border-(--border-default) shadow-2xl flex flex-col"
            >
              {panel === 'create' && (
                <DeptForm onSave={handleCreateOrUpdate} onClose={() => setPanel(null)} saving={saving} />
              )}
              {panel !== 'create' && panel.kind === 'edit' && (
                <DeptForm initial={panel.dept} onSave={handleCreateOrUpdate} onClose={() => setPanel(null)} saving={saving} />
              )}
              {panel !== 'create' && panel.kind === 'hod' && (
                <AssignHodPanel
                  dept={panel.dept}
                  eligible={eligible}
                  onAssign={handleAssignHod}
                  onRemove={handleRemoveHod}
                  onClose={() => setPanel(null)}
                  saving={saving}
                />
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
