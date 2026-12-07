'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { DURATION, EASE } from '@/src/lib/motion';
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

const DeptRow: React.FC<DeptRowProps> = ({ dept, onEdit, onAssignHod, onToggle }) => {
  const hod = dept.assignedHod;
  const hasBranches = dept.branches.length > 0;

  return (
    <Card className="p-4 flex items-center gap-4 hover:border-(--brand-gold) transition-all">
      {/* Icon */}
      <div className="w-10 h-10 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold) shrink-0">
        <Building2 className="w-5 h-5" />
      </div>

      {/* Department Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <span className="font-mono text-xs font-bold text-(--brand-gold) bg-(--accent-gold-subtle) px-2 py-0.5 rounded-lg">{dept.code}</span>
          <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">TVET</span>
          {hasBranches && (
            <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20">SP</span>
          )}
          <Badge variant={dept.isActive ? 'emerald' : 'glass'} className="text-[10px]">{dept.isActive ? 'Active' : 'Inactive'}</Badge>
        </div>
        <h3 className="font-serif text-base font-bold text-(--text-primary) truncate">{dept.name}</h3>
      </div>

      {/* Stats */}
      <div className="hidden lg:flex items-center gap-4 shrink-0">
        <div className="text-center">
          <p className="font-mono text-sm font-bold text-(--text-primary)">{dept._count.studentRecords}</p>
          <p className="font-sans text-[10px] text-(--text-faint)">Students</p>
        </div>
        <div className="text-center">
          <p className="font-mono text-sm font-bold text-(--text-primary)">{dept._count.courses}</p>
          <p className="font-sans text-[10px] text-(--text-faint)">Courses</p>
        </div>
        <div className="text-center">
          <p className="font-mono text-sm font-bold text-(--text-primary)">{dept._count.instructors}</p>
          <p className="font-sans text-[10px] text-(--text-faint)">Instructors</p>
        </div>
      </div>

      {/* HOD Info */}
      <div className="hidden md:flex items-center gap-2 shrink-0 min-w-[160px]">
        {hod ? (
          <>
            <div className="w-8 h-8 rounded-lg bg-(--status-success-bg) border border-(--status-success)/20 flex items-center justify-center text-(--status-success) font-bold text-sm font-serif shrink-0">
              {hod.name.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-sans text-xs font-semibold text-(--text-primary) truncate">{hod.name}</p>
              <p className="font-mono text-[10px] text-(--text-faint)">HOD</p>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <UserX className="w-4 h-4 text-(--text-faint)" />
            <p className="font-sans text-xs text-(--text-faint)">No HOD</p>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-2 shrink-0">
        <Button variant="ghost" size="sm" icon={<Pencil className="w-3.5 h-3.5" />} onClick={onEdit} className="hidden sm:flex">
          <span className="sr-only">Edit</span>
        </Button>
        <Button variant="ghost" size="sm" icon={<UserCheck className="w-3.5 h-3.5" />} onClick={onAssignHod} className="hidden sm:flex">
          <span className="sr-only">Assign HOD</span>
        </Button>
        <Button variant="ghost" size="sm" icon={<Power className="w-3.5 h-3.5" />} onClick={onToggle}>
          <span className="sr-only">{dept.isActive ? 'Disable' : 'Enable'}</span>
        </Button>
      </div>
    </Card>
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
    <Card className="p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            <span className="font-mono text-xs font-bold text-(--brand-gold) bg-(--accent-gold-subtle) px-2 py-0.5 rounded-lg">{dept.code}</span>
            <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-blue-500/10 text-blue-400 border border-blue-500/20">TVET</span>
            {hasBranches && (
              <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20">SP</span>
            )}
            <Badge variant={dept.isActive ? 'emerald' : 'glass'}>{dept.isActive ? 'Active' : 'Inactive'}</Badge>
          </div>
          <h3 className="font-serif text-base font-bold text-(--text-primary)">{dept.name}</h3>
          {dept.description && <p className="font-sans text-xs text-(--text-faint) mt-1 line-clamp-2">{dept.description}</p>}
        </div>
        <div className="w-10 h-10 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold) shrink-0">
          <Building2 className="w-5 h-5" />
        </div>
      </div>

      {/* Aggregate stats */}
      <div className="grid grid-cols-4 gap-2">
        {[
          { icon: <GraduationCap className="w-3.5 h-3.5" />, value: dept._count.studentRecords, label: 'Students' },
          { icon: <BookOpen className="w-3.5 h-3.5" />,      value: dept._count.courses,        label: 'Courses' },
          { icon: <UserCog className="w-3.5 h-3.5" />,       value: dept._count.instructors,    label: 'Instructors' },
          { icon: <Users className="w-3.5 h-3.5" />,         value: dept._count.programs,       label: 'Programs' },
        ].map(s => (
          <div key={s.label} className="text-center bg-(--hover-overlay) rounded-xl p-2">
            <div className="flex justify-center text-(--text-faint) mb-0.5">{s.icon}</div>
            <p className="font-mono text-sm font-bold text-(--text-primary)">{s.value}</p>
            <p className="font-sans text-[10px] text-(--text-faint)">{s.label}</p>
          </div>
        ))}
      </div>

      {/* HOD */}
      <div className={`p-3 rounded-xl border ${hod ? 'border-(--status-success)/20 bg-(--status-success-bg)' : 'border-(--border-subtle) bg-(--hover-overlay)'}`}>
        {hod ? (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-(--status-success-bg) border border-(--status-success)/20 flex items-center justify-center text-(--status-success) font-bold text-sm font-serif shrink-0">
              {hod.name.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-sans text-xs font-semibold text-(--status-success)">Head of Department</p>
              <p className="font-sans text-sm font-bold text-(--text-primary) truncate">{hod.name}</p>
              <p className="font-mono text-[10px] text-(--text-faint)">{hod.employeeId} · manages TVET & SP</p>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-(--hover-overlay) border border-(--border-subtle) flex items-center justify-center text-(--text-faint)">
              <UserX className="w-4 h-4" />
            </div>
            <div>
              <p className="font-sans text-xs font-semibold text-(--status-danger)">No HOD Assigned</p>
              <p className="font-sans text-xs text-(--text-faint)">Click "Assign HOD" to set one</p>
            </div>
          </div>
        )}
      </div>

      {/* TVET + SP branches toggle */}
      {hasBranches && (
        <div className="space-y-2">
          <button
            onClick={() => setBranchesOpen(v => !v)}
            className="w-full flex items-center justify-between text-xs font-semibold text-(--text-secondary) uppercase tracking-wide hover:text-(--text-primary) transition-colors"
          >
            <span>Academic Branches (TVET + Short Program)</span>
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

      {/* Programs row (parent TVET programs) */}
      {dept.programs.length > 0 && !hasBranches && (
        <div className="flex flex-wrap gap-1.5">
          {dept.programs.slice(0, 4).map(p => (
            <span key={p.id} className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${p.isActive ? 'bg-(--accent-gold-subtle) text-(--brand-gold)' : 'bg-(--hover-overlay) text-(--text-faint)'}`}>
              {p.code}
            </span>
          ))}
          {dept.programs.length > 4 && (
            <span className="font-sans text-[10px] text-(--text-faint) self-center">+{dept.programs.length - 4} more</span>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-2 pt-1 border-t border-(--border-subtle)">
        <Button variant="ghost" size="sm" className="flex-1" icon={<Pencil className="w-3.5 h-3.5" />} onClick={onEdit}>Edit</Button>
        <Button variant="ghost" size="sm" className="flex-1" icon={<UserCheck className="w-3.5 h-3.5" />} onClick={onAssignHod}>
          {hod ? 'Change HOD' : 'Assign HOD'}
        </Button>
        <Button variant="ghost" size="sm" icon={<Power className="w-3.5 h-3.5" />} onClick={onToggle}>
          {dept.isActive ? 'Disable' : 'Enable'}
        </Button>
      </div>
    </Card>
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
        <div className="flex items-center justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-(--text-faint)" /></div>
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
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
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
