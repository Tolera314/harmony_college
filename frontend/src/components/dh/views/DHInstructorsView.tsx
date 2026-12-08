'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { SavePdfButton } from '../../ui/SavePdfButton';
import { ViewToggle } from '../../ui/ViewToggle';
import { Table } from '../../ui/Table';
import { useViewMode } from '@/src/hooks/useViewMode';
import { motion, AnimatePresence } from 'motion/react';
import { DURATION, EASE, SPRING } from '@/src/lib/motion';
import { UserCog, Loader2, Search, Mail, Phone, BookOpen, BarChart2, X, Calendar, Award, MapPin, Briefcase, Clock, Users, GraduationCap } from 'lucide-react';
import { Card } from '../../ui/Card';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/States';
import { hodInstructorsApi, hodTeachingApi, type DHInstructor, type TeachingStatus } from '../../../lib/hodApi';
import { WithProgramType } from '../../../types/programType';

export const DHInstructorsView: React.FC<WithProgramType & {
  /** Called after the HOD assigns themself as instructor, so the header switch appears. */
  onInstructorRoleAdded?: () => void;
}> = ({ programType, onInstructorRoleAdded }) => {
  const [instructors, setInstructors] = useState<DHInstructor[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [error,       setError]       = useState<string | null>(null);
  const [search,      setSearch]      = useState('');
  const [filter,      setFilter]      = useState<'all' | 'active' | 'inactive'>('all');
  const [selectedInstructor, setSelectedInstructor] = useState<DHInstructor | null>(null);
  const [viewMode, setViewMode] = useViewMode('hod-instructors');

  // Multi-role: HOD teaching status
  const [teachingStatus, setTeachingStatus] = useState<TeachingStatus | null>(null);
  const [assigningSelf,  setAssigningSelf]  = useState(false);
  const [assignMsg,      setAssignMsg]      = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setInstructors(await hodInstructorsApi.list()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to load instructors'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Load teaching status
  useEffect(() => {
    hodTeachingApi.getStatus().then(setTeachingStatus).catch(() => {});
  }, []);

  const handleSelfAssign = async () => {
    setAssigningSelf(true); setAssignMsg('');
    try {
      const res = await hodTeachingApi.selfAssign();
      setAssignMsg(res.message);
      setTeachingStatus(prev => prev ? { ...prev, isInstructor: true, canSelfAssign: false } : prev);
      onInstructorRoleAdded?.();
      // Reload instructors list to include self
      load();
    } catch (e) {
      setAssignMsg(e instanceof Error ? e.message : 'Failed to assign instructor role.');
    } finally {
      setAssigningSelf(false);
    }
  };


  // Close drawer on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setSelectedInstructor(null); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const filtered = instructors.filter(i => {
    const q = search.toLowerCase();
    const matchSearch = !q || i.user.fullName.toLowerCase().includes(q) || i.employeeId.toLowerCase().includes(q) || (i.specialization ?? '').toLowerCase().includes(q);
    const matchFilter = filter === 'all' || (filter === 'active' ? i.isActive : !i.isActive);
    return matchSearch && matchFilter;
  });

  if (error) return <ErrorState variant="generic" title="Instructors unavailable" description={error} onRetry={load} />;

  const totalHours = instructors.reduce((a, i) => a + i.totalCreditHours, 0);
  const activeCount = instructors.filter(i => i.isActive).length;

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...DURATION.medium, ...EASE.out }} className="space-y-6 pb-16">

      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-serif text-2xl font-bold text-(--text-primary)">Instructors</h1>
          <p className="font-sans text-sm text-(--text-secondary) mt-1">Department instructors with workload overview</p>
        </div>
        <SavePdfButton compact csv build={() => ({
          filename: 'Department_Instructors', title: 'Department Instructors',
          subtitle: search ? `Search: ${search}` : undefined,
          headers: ['Name', 'Title', 'Employee ID', 'Specialization', 'Email', 'Phone', 'Offerings', 'Credit Hours', 'ECTS', 'Status'],
          rows: filtered.map(i => [i.user.fullName, i.title, i.employeeId, i.specialization, i.user.email, i.user.phone, i.assignedOfferings, i.totalCreditHours, i.totalEcts, i.isActive ? 'Active' : 'Inactive']),
        })} />
      </div>

      {/* HOD Teaching Action Card */}
      {/* Offer self-assignment only; once the HOD also teaches, the HOD | Instructor
          switch in the header takes over (no duplicate banner here). */}
      {teachingStatus && !teachingStatus.isInstructor && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="rounded-2xl border overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, rgba(233,195,73,0.08), rgba(233,195,73,0.03))',
            borderColor: 'rgba(233,195,73,0.25)',
          }}
        >
          <div className="p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="flex-shrink-0 w-11 h-11 rounded-xl flex items-center justify-center"
              style={{ background: 'rgba(233,195,73,0.15)', color: '#E9C349' }}>
              <GraduationCap className="w-6 h-6" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm" style={{ color: '#E9C349' }}>Teach in This Department</p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                As HOD, you can also take on instructor duties. Assign yourself as an instructor to teach courses in your department.
              </p>
              {assignMsg && (
                <p className="text-xs mt-1.5 font-medium" style={{ color: assignMsg.startsWith('You already') || assignMsg.startsWith('Failed') ? '#f87171' : '#10b981' }}>
                  {assignMsg}
                </p>
              )}
            </div>
            <div className="flex-shrink-0 flex gap-2">
              <Button variant="primary" size="sm" onClick={handleSelfAssign} disabled={assigningSelf} id="self-assign-instructor-btn">
                {assigningSelf ? <Loader2 className="w-4 h-4 animate-spin" /> : <><GraduationCap className="w-4 h-4 mr-1" />Assign Myself</>}
              </Button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Instructors', value: instructors.length,   color: 'text-(--brand-gold)' },
          { label: 'Active',            value: activeCount,           color: 'text-(--status-success)' },
          { label: 'On Leave / Inactive', value: instructors.length - activeCount, color: 'text-(--status-warning)' },
          { label: 'Total Credit Hours', value: totalHours,           color: 'text-(--status-info)' },
        ].map(s => (
          <Card key={s.label} hoverable={false} className="p-4">
            <p className={`font-mono text-2xl font-bold ${s.color}`}>{s.value}</p>
            <p className="font-sans text-xs text-(--text-faint) mt-0.5">{s.label}</p>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-(--text-faint)" />
          <input
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-(--border-default) bg-(--bg-modal) text-(--text-primary) text-sm font-sans focus:outline-none focus:border-(--brand-gold) focus:ring-2 focus:ring-(--brand-gold)/20 transition-all placeholder:text-(--text-faint)"
            placeholder="Search by name, ID, or specialization..."
            value={search} onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          {(['all', 'active', 'inactive'] as const).map(f => (
            <Button key={f} variant={filter === f ? 'primary' : 'outline'} size="sm" onClick={() => setFilter(f)}>
              {f.charAt(0).toUpperCase() + f.slice(1)}
            </Button>
          ))}
          <ViewToggle value={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-(--text-faint)" /></div>
      ) : filtered.length === 0 ? (
        <Card hoverable={false} className="py-16 text-center">
          <UserCog className="w-10 h-10 text-(--text-faint) mx-auto mb-3" />
          <p className="font-sans text-sm text-(--text-secondary)">{search ? 'No instructors match your search.' : 'No instructors in this department.'}</p>
        </Card>
      ) : viewMode === 'rows' ? (
        <Table
          ariaLabel="Instructors"
          data={filtered}
          keyExtractor={i => i.id}
          onRowClick={i => setSelectedInstructor(i)}
          columns={[
            { header: 'Instructor', cell: i => (
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold) font-serif font-bold shrink-0">
                  {i.user.fullName.charAt(0)}
                </div>
                <div className="min-w-0">
                  <p className="font-serif font-bold text-(--text-primary) truncate">{i.user.fullName}</p>
                  <p className="font-mono text-[11px] text-(--brand-gold)">{i.title} · {i.employeeId}</p>
                </div>
              </div>
            ) },
            { header: 'Specialization', cell: i => <span className="text-xs text-(--text-secondary)">{i.specialization ?? '—'}</span> },
            { header: 'Contact', cell: i => (
              <div className="text-xs text-(--text-muted)">
                <p className="truncate max-w-[200px]">{i.user.email ?? '—'}</p>
                {i.user.phone && <p>{i.user.phone}</p>}
              </div>
            ) },
            { header: 'Offerings', align: 'center', cell: i => <span className="font-mono font-bold">{i.assignedOfferings}</span> },
            { header: 'Cr. Hours', align: 'center', cell: i => <span className="font-mono font-bold">{i.totalCreditHours}</span> },
            { header: 'ECTS', align: 'center', cell: i => <span className="font-mono font-bold">{i.totalEcts}</span> },
            { header: 'Status', cell: i => <Badge variant={i.isActive ? 'emerald' : 'glass'} className="text-[10px]">{i.isActive ? 'Active' : 'Inactive'}</Badge> },
          ]}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map(inst => (
            <Card 
              key={inst.id} 
              className="p-5 cursor-pointer transition-all hover:shadow-lg hover:scale-[1.02]"
              onClick={() => setSelectedInstructor(inst)}
            >
              <div className="flex items-start gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold) font-serif font-bold text-lg shrink-0">
                  {inst.user.fullName.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <h3 className="font-serif text-sm font-bold text-(--text-primary) truncate">{inst.user.fullName}</h3>
                    <Badge variant={inst.isActive ? 'emerald' : 'glass'} className="shrink-0">{inst.isActive ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="font-mono text-xs text-(--brand-gold)">{inst.title} · {inst.employeeId}</p>
                  {inst.specialization && <p className="font-sans text-xs text-(--text-faint) mt-0.5">{inst.specialization}</p>}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-4">
                {[
                  { label: 'Offerings',  value: inst.assignedOfferings, icon: <BookOpen className="w-3 h-3" /> },
                  { label: 'Cr. Hours',  value: inst.totalCreditHours,  icon: <BarChart2 className="w-3 h-3" /> },
                  { label: 'ECTS',       value: inst.totalEcts,          icon: <BarChart2 className="w-3 h-3" /> },
                ].map(s => (
                  <div key={s.label} className="text-center bg-(--hover-overlay) rounded-xl p-2">
                    <div className="flex justify-center text-(--text-faint) mb-0.5">{s.icon}</div>
                    <p className="font-mono text-sm font-bold text-(--text-primary)">{s.value}</p>
                    <p className="font-sans text-[10px] text-(--text-faint)">{s.label}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 text-xs font-sans text-(--text-secondary)">
                {inst.user.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-(--text-faint)" />
                    <span className="truncate">{inst.user.email}</span>
                  </div>
                )}
                {inst.user.phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-(--text-faint)" />
                    <span>{inst.user.phone}</span>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Instructor Detail Drawer */}
      <AnimatePresence>
        {selectedInstructor && (
          <div className="fixed inset-0 z-50 overflow-hidden" role="dialog" aria-modal="true">
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              exit={{ opacity: 0 }}
              transition={{ ...DURATION.standard, ...EASE.inOut }}
              className="absolute inset-0 bg-black"
              onClick={() => setSelectedInstructor(null)}
            />

            {/* Drawer panel */}
            <div className="absolute inset-y-0 right-0 max-w-full flex pl-10">
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={SPRING.drawer}
                className="w-screen max-w-2xl flex flex-col shadow-2xl bg-(--bg-modal) border-l border-(--border-default)"
              >
                {/* Header */}
                <div className="p-6 flex items-start justify-between gap-4 sticky top-0 z-10 backdrop-blur-xl shrink-0 border-b border-(--border-default) bg-(--bg-modal-hdr)">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-14 h-14 rounded-xl bg-(--accent-gold-subtle) border-2 border-(--accent-gold-border) flex items-center justify-center text-(--brand-gold) font-serif font-bold text-2xl shrink-0">
                      {selectedInstructor.user.fullName.charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <h2 className="font-serif text-xl font-bold text-(--text-primary) truncate">
                          {selectedInstructor.user.fullName}
                        </h2>
                        <Badge variant={selectedInstructor.isActive ? 'emerald' : 'glass'}>
                          {selectedInstructor.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <p className="font-sans text-sm text-(--text-secondary)">{selectedInstructor.title}</p>
                      <p className="font-mono text-xs text-(--brand-gold) mt-0.5">{selectedInstructor.employeeId}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedInstructor(null)}
                    className="p-2 rounded-lg transition-colors shrink-0 hover:bg-(--hover-overlay) text-(--text-muted)"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6">
                  
                  {/* Contact Information */}
                  <div className="space-y-3">
                    <h3 className="font-mono text-xs uppercase tracking-widest text-(--brand-gold) flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5" />
                      Contact Information
                    </h3>
                    <div className="grid grid-cols-1 gap-3">
                      {selectedInstructor.user.email && (
                        <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
                          <div className="flex items-center gap-2 mb-1">
                            <Mail className="w-4 h-4 text-(--text-faint)" />
                            <span className="font-sans text-xs text-(--text-faint)">Email</span>
                          </div>
                          <p className="font-sans text-sm text-(--text-primary) break-all">{selectedInstructor.user.email}</p>
                        </div>
                      )}
                      {selectedInstructor.user.phone && (
                        <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
                          <div className="flex items-center gap-2 mb-1">
                            <Phone className="w-4 h-4 text-(--text-faint)" />
                            <span className="font-sans text-xs text-(--text-faint)">Phone</span>
                          </div>
                          <p className="font-sans text-sm text-(--text-primary)">{selectedInstructor.user.phone}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Academic Information */}
                  {selectedInstructor.specialization && (
                    <div className="space-y-3">
                      <h3 className="font-mono text-xs uppercase tracking-widest text-(--brand-gold) flex items-center gap-2">
                        <Award className="w-3.5 h-3.5" />
                        Academic Details
                      </h3>
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
                        <div className="flex items-center gap-2 mb-1">
                          <Briefcase className="w-4 h-4 text-(--text-faint)" />
                          <span className="font-sans text-xs text-(--text-faint)">Specialization</span>
                        </div>
                        <p className="font-sans text-sm text-(--text-primary)">{selectedInstructor.specialization}</p>
                      </div>
                    </div>
                  )}

                  {/* Workload Statistics */}
                  <div className="space-y-3">
                    <h3 className="font-mono text-xs uppercase tracking-widest text-(--brand-gold) flex items-center gap-2">
                      <BarChart2 className="w-3.5 h-3.5" />
                      Workload Summary
                    </h3>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle) text-center">
                        <div className="flex justify-center text-(--brand-gold) mb-2">
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <p className="font-mono text-2xl font-bold text-(--text-primary) mb-1">
                          {selectedInstructor.assignedOfferings}
                        </p>
                        <p className="font-sans text-xs text-(--text-faint)">Course Offerings</p>
                      </div>
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle) text-center">
                        <div className="flex justify-center text-(--status-success) mb-2">
                          <Clock className="w-5 h-5" />
                        </div>
                        <p className="font-mono text-2xl font-bold text-(--text-primary) mb-1">
                          {selectedInstructor.totalCreditHours}
                        </p>
                        <p className="font-sans text-xs text-(--text-faint)">Credit Hours</p>
                      </div>
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle) text-center">
                        <div className="flex justify-center text-(--status-info) mb-2">
                          <Award className="w-5 h-5" />
                        </div>
                        <p className="font-mono text-2xl font-bold text-(--text-primary) mb-1">
                          {selectedInstructor.totalEcts}
                        </p>
                        <p className="font-sans text-xs text-(--text-faint)">ECTS Points</p>
                      </div>
                    </div>
                  </div>

                  {/* Status & Employment */}
                  <div className="space-y-3">
                    <h3 className="font-mono text-xs uppercase tracking-widest text-(--brand-gold) flex items-center gap-2">
                      <Users className="w-3.5 h-3.5" />
                      Employment Status
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge variant={selectedInstructor.isActive ? 'emerald' : 'glass'} className="shrink-0">
                            {selectedInstructor.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                          <span className="font-sans text-xs text-(--text-faint)">Status</span>
                        </div>
                        <p className="font-sans text-sm text-(--text-primary) font-semibold">
                          {selectedInstructor.isActive ? 'Active Faculty' : 'Inactive'}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-(--hover-overlay) border border-(--border-subtle)">
                        <div className="flex items-center gap-2 mb-1">
                          <Briefcase className="w-4 h-4 text-(--text-faint)" />
                          <span className="font-sans text-xs text-(--text-faint)">Position</span>
                        </div>
                        <p className="font-sans text-sm text-(--text-primary) font-semibold">{selectedInstructor.title}</p>
                      </div>
                    </div>
                  </div>

                  {/* Additional Info */}
                  <div className="p-4 rounded-xl bg-(--accent-gold-subtle) border border-(--accent-gold-border)">
                    <div className="flex items-start gap-2">
                      <BookOpen className="w-4 h-4 text-(--brand-gold) mt-0.5 shrink-0" />
                      <div>
                        <p className="font-sans text-xs font-semibold text-(--brand-gold) mb-1">Department Faculty</p>
                        <p className="font-sans text-xs text-(--text-secondary) leading-relaxed">
                          This instructor is assigned to your department and is available for course assignments and academic activities.
                        </p>
                      </div>
                    </div>
                  </div>

                </div>
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

