'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { SavePdfButton } from '../../ui/SavePdfButton';
import { motion } from 'motion/react';
import { DURATION, EASE } from '@/src/lib/motion';
import {
  Users, Search, Download, Eye, EyeOff, UserX, Edit, Trash2,
  Phone, Mail, AlertTriangle, Send, CheckCircle2, RotateCw, Loader2, Check, Link2, Ban,
} from 'lucide-react';
import {
  hrEmployeesApi, hrDepartmentsApi, hrAcademicDepartmentsApi,
  type HREmployeeApi, type HRDepartmentApi, type HRAcademicDepartment,
  EMPLOYMENT_TYPE_LABEL, CONTRACT_STATUS_LABEL, EMPLOYEE_STATUS_LABEL,
} from '../../../lib/hrApi';
import { DHPageHeader }     from '../../dh/DHPageHeader';
import { Badge }            from '../../ui/Badge';
import { Button }           from '../../ui/Button';
import { Input }            from '../../ui/Input';
import { SlidePanel }       from '../../ui/SlidePanel';
import { ConfirmModal }     from '../../ui/ConfirmModal';
import { InvitationLinkModal } from '../../ui/InvitationLinkModal';
import { copyText }         from '../../../lib/clipboard';
import type { InvitationDeliveryMethod } from '../../../lib/adminApi';
import { SkeletonPage, ErrorState, InlineError } from '../../ui/States';
import { EmployeeFormPanel } from '../EmployeeFormPanel';
import { formatFullName }   from '../../../lib/validationUtils';

// ── HR-allowed invite roles (NO ADMIN, SUPER_ADMIN, STUDENT) ──────────────────
const HR_INVITE_ROLES = [
  { value: 'INSTRUCTOR',      label: 'Instructor / Lecturer' },
  { value: 'DEPARTMENT_HEAD', label: 'Department Head (HoD)' },
  { value: 'REGISTRAR',       label: 'Registrar Officer' },
  { value: 'FINANCE_OFFICER', label: 'Finance Officer' },
  { value: 'HR_OFFICER',      label: 'HR Officer' },
] as const;

// ── Badge helpers ─────────────────────────────────────────────────────────────
function statusBadge(s: HREmployeeApi['status']) {
  const m: Record<string, 'emerald' | 'amber' | 'glass' | 'rose' | 'gold'> = {
    ACTIVE: 'emerald', PENDING: 'gold', ON_LEAVE: 'amber', INACTIVE: 'glass', TERMINATED: 'rose',
  };
  return <Badge variant={m[s] ?? 'glass'}>{(EMPLOYEE_STATUS_LABEL as Record<string, string>)[s] ?? s}</Badge>;
}

function contractBadge(s: HREmployeeApi['contractStatus']) {
  const m: Record<string, 'emerald' | 'amber' | 'rose' | 'gold'> = {
    ACTIVE: 'emerald', EXPIRING_SOON: 'amber', EXPIRED: 'rose', PROBATION: 'gold',
  };
  return <Badge variant={m[s] ?? 'glass'}>{(CONTRACT_STATUS_LABEL as Record<string, string>)[s] ?? s}</Badge>;
}

// ── Masked sensitive field ────────────────────────────────────────────────────
function MaskedField({ value }: { value: string }) {
  const [revealed, setRevealed] = useState(false);
  const masked = value.slice(0, 2) + '•'.repeat(Math.max(0, value.length - 4)) + value.slice(-2);
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setRevealed(false), 30000);
    return () => clearTimeout(t);
  }, [revealed]);
  return (
    <span className="flex items-center gap-2">
      <span className="font-mono text-xs text-(--text-secondary)">{revealed ? value : masked}</span>
      <button type="button" onClick={() => setRevealed(p => !p)}
        className="text-(--text-faint) hover:text-(--brand-gold) transition-colors">
        {revealed ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
      </button>
    </span>
  );
}

// ── CSV export ────────────────────────────────────────────────────────────────
function exportCsv(data: HREmployeeApi[]) {
  const headers = ['Employee Code', 'Full Name', 'Department', 'Position', 'Role', 'Type', 'Status', 'Contract', 'Email', 'Phone', 'Hire Date'];
  const rows = data.map(e => [
    e.employeeCode, e.fullName, e.department?.name ?? '', e.position, e.systemRole ?? '',
    (EMPLOYMENT_TYPE_LABEL as Record<string, string>)[e.employmentType] ?? e.employmentType,
    (EMPLOYEE_STATUS_LABEL as Record<string, string>)[e.status]         ?? e.status,
    (CONTRACT_STATUS_LABEL as Record<string, string>)[e.contractStatus] ?? e.contractStatus,
    e.email, e.phone ?? '', new Date(e.hireDate).toLocaleDateString(),
  ]);
  const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = 'employees.csv';
  a.click();
}

// ─────────────────────────────────────────────────────────────────────────────

const PER_PAGE = 10;

export const HREmployeesView: React.FC = () => {
  const [empList,    setEmpList]    = useState<HREmployeeApi[]>([]);
  const [depts,      setDepts]      = useState<HRDepartmentApi[]>([]);
  const [total,      setTotal]      = useState(0);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState<string | null>(null);

  // filters
  const [search,       setSearch]       = useState('');
  const [deptFilter,   setDeptFilter]   = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [typeFilter,   setTypeFilter]   = useState('All');
  const [roleFilter,   setRoleFilter]   = useState('All');
  const [page,         setPage]         = useState(1);

  // panel / modal state
  const [profileEmp,       setProfileEmp]       = useState<HREmployeeApi | null>(null);
  const [profileFull,      setProfileFull]      = useState<HREmployeeApi | null>(null);
  const [loadingFull,      setLoadingFull]      = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<HREmployeeApi | null>(null);
  const [deleteTarget,     setDeleteTarget]     = useState<HREmployeeApi | null>(null);
  const [deleting,         setDeleting]         = useState(false);

  // invitation action state (per-row Invite/Resend buttons)
  const [invitingId,     setInvitingId]     = useState<string | null>(null);
  const [inviteMessage,  setInviteMessage]  = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [linkFallback,   setLinkFallback]   = useState<{ email: string; link: string } | null>(null);
  const [inviteConfirm,  setInviteConfirm]  = useState<{ emp: HREmployeeApi; action: 'copyLink' | 'revoke' } | null>(null);

  /** Copies a freshly issued invitation link; opens the link modal if the clipboard is blocked. */
  const deliverCopiedLink = async (email: string, link: string, message: string) => {
    if (await copyText(link)) {
      setInviteMessage({ type: 'success', text: `${message} — copied to clipboard. No email was sent.` });
    } else {
      setLinkFallback({ email, link });
    }
  };

  // ── Invite Staff SlidePanel state ───────────────────────────────────────────
  const [invitePanelOpen,    setInvitePanelOpen]    = useState(false);
  const [acadDepts,          setAcadDepts]          = useState<HRAcademicDepartment[]>([]);
  const [invForm, setInvForm] = useState({
    fullName: '', email: '', phone: '', role: 'INSTRUCTOR', departmentId: '',
    nationalId: '', gender: 'MALE', employmentType: 'FULL_TIME', basicSalary: '15000',
    hireDate: new Date().toISOString().split('T')[0], education: '', experienceYears: '0',
    bankAccount: '', emergencyName: '', emergencyPhone: '', emergencyRelation: '',
    specialization: '',
  });
  const [invSubmitting, setInvSubmitting] = useState(false);
  const [invError,      setInvError]      = useState('');
  
  // Validation helpers for National ID and Phone
  const validateNationalId = (id: string): boolean => {
    const digits = id.replace(/\D/g, '');
    return digits.length === 16;
  };
  
  const validateEthiopianPhone = (phone: string): boolean => {
    const cleaned = phone.replace(/\s/g, '');
    // Match +251 9XXXXXXXX or 09XXXXXXXX
    return /^(\+251|0)9\d{8}$/.test(cleaned);
  };
  
  const formatNationalId = (value: string): string => {
    // Only allow digits, max 16
    return value.replace(/\D/g, '').slice(0, 16);
  };
  
  const formatEthiopianPhone = (value: string): string => {
    let cleaned = value.replace(/[^\d+]/g, '');
    // If starts with 0, allow it
    // If starts with +251, allow it
    if (cleaned.startsWith('0')) {
      cleaned = cleaned.slice(0, 10); // 09XXXXXXXX
    } else if (cleaned.startsWith('+251')) {
      cleaned = '+251' + cleaned.slice(4).replace(/\D/g, '').slice(0, 9); // +251 9XXXXXXXX
    } else if (cleaned.startsWith('251')) {
      cleaned = '+251' + cleaned.slice(3).replace(/\D/g, '').slice(0, 9);
    } else {
      cleaned = cleaned.slice(0, 10);
    }
    return cleaned;
  };

  // ── Shared form panel state ─────────────────────────────────────────────────
  const [formPanelOpen,    setFormPanelOpen]    = useState(false);
  const [formPanelMode,    setFormPanelMode]    = useState<'create' | 'edit'>('create');
  const [formPanelEmployee, setFormPanelEmployee] = useState<HREmployeeApi | null>(null);

  // ── Load employees + departments ────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [res, deptRes] = await Promise.all([
        hrEmployeesApi.list({
          page,
          limit: PER_PAGE,
          search:         search        || undefined,
          departmentId:   deptFilter    !== 'All' ? deptFilter    : undefined,
          status:         statusFilter  !== 'All' ? statusFilter  : undefined,
          employmentType: typeFilter    !== 'All' ? typeFilter    : undefined,
          systemRole:     roleFilter    !== 'All' ? roleFilter    : undefined,
        }),
        hrDepartmentsApi.list(),
      ]);
      setEmpList(res.employees);
      setTotal(res.total);
      setDepts(deptRes);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load employees'); }
    finally { setLoading(false); }
  }, [page, search, deptFilter, statusFilter, typeFilter, roleFilter]);

  useEffect(() => { load(); }, [load]);

  const totalPages = Math.ceil(total / PER_PAGE);

  // ── Open Invite Staff panel ──────────────────────────────────────────────────
  const openInvitePanel = async () => {
    setInvError('');
    try {
      const depts = await hrAcademicDepartmentsApi.list();
      setAcadDepts(depts);
      // Default: Instructor role → first academic dept
      setInvForm({ 
        fullName: '', email: '', phone: '', role: 'INSTRUCTOR',
        departmentId: depts[0]?.id || '',
        nationalId: '', gender: 'MALE', employmentType: 'FULL_TIME', basicSalary: '15000',
        hireDate: new Date().toISOString().split('T')[0], education: '', experienceYears: '0',
        bankAccount: '', emergencyName: '', emergencyPhone: '', emergencyRelation: '',
        specialization: '',
      });
    } catch {
      setInvForm({ 
        fullName: '', email: '', phone: '', role: 'INSTRUCTOR', departmentId: '',
        nationalId: '', gender: 'MALE', employmentType: 'FULL_TIME', basicSalary: '15000',
        hireDate: new Date().toISOString().split('T')[0], education: '', experienceYears: '0',
        bankAccount: '', emergencyName: '', emergencyPhone: '', emergencyRelation: '',
        specialization: '',
      });
    }
    setInvitePanelOpen(true);
  };

  // ── Submit Invite Staff ──────────────────────────────────────────────────────
  const handleInviteStaff = (e: React.FormEvent) => {
    e.preventDefault();
    submitInviteStaff('EMAIL');
  };

  const submitInviteStaff = async (deliveryMethod: InvitationDeliveryMethod) => {
    const isAcademic = invForm.role === 'INSTRUCTOR' || invForm.role === 'DEPARTMENT_HEAD';
    
    // Basic required field validation
    if (!invForm.fullName || !invForm.email || !invForm.phone || (isAcademic && !invForm.departmentId)) {
      setInvError(`Full name, email, phone, and ${isAcademic ? 'academic department ' : ''}are required.`);
      return;
    }
    
    // Phone number validation
    if (!validateEthiopianPhone(invForm.phone)) {
      setInvError('Phone number must be in Ethiopian format: +251 9XXXXXXXX or 09XXXXXXXX');
      return;
    }
    
    // Emergency phone validation (only if provided)
    if (invForm.emergencyPhone && !validateEthiopianPhone(invForm.emergencyPhone)) {
      setInvError('Emergency phone number must be in Ethiopian format: +251 9XXXXXXXX or 09XXXXXXXX');
      return;
    }
    
    // National ID validation (only if provided)
    if (invForm.nationalId && !validateNationalId(invForm.nationalId)) {
      setInvError('National ID must be exactly 16 digits');
      return;
    }
    
    setInvError(''); setInvSubmitting(true);
    try {
      const res = await fetch('/api/hr/invitations', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName:          invForm.fullName.trim(),
          email:             invForm.email.trim(),
          phone:             invForm.phone.trim(),
          role:              invForm.role,
          departmentId:      isAcademic ? (invForm.departmentId || undefined) : invForm.departmentId || undefined,
          nationalId:        invForm.nationalId.trim() || undefined,
          gender:            invForm.gender,
          employmentType:    invForm.employmentType,
          basicSalary:       parseFloat(invForm.basicSalary) || 15000,
          hireDate:          invForm.hireDate,
          education:         invForm.education.trim() || undefined,
          experienceYears:   parseInt(invForm.experienceYears) || 0,
          bankAccount:       invForm.bankAccount.trim() || undefined,
          emergencyName:     invForm.emergencyName.trim() || undefined,
          emergencyPhone:    invForm.emergencyPhone.trim() || undefined,
          emergencyRelation: invForm.emergencyRelation.trim() || undefined,
          specialization:    invForm.specialization.trim() || undefined,
          deliveryMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? data.message ?? 'Failed to send invitation');
      setInvitePanelOpen(false);
      if (deliveryMethod === 'LINK' && data.invitationLink) {
        await deliverCopiedLink(data.invitation?.email ?? invForm.email, data.invitationLink, data.message ?? 'Invitation link created');
      } else {
        setInviteMessage({ type: 'success', text: data.message ?? `Invitation sent to ${invForm.email}` });
      }
      setInvForm({ 
        fullName: '', email: '', phone: '', role: 'INSTRUCTOR', departmentId: '',
        nationalId: '', gender: 'MALE', employmentType: 'FULL_TIME', basicSalary: '15000',
        hireDate: new Date().toISOString().split('T')[0], education: '', experienceYears: '0',
        bankAccount: '', emergencyName: '', emergencyPhone: '', emergencyRelation: '',
        specialization: '',
      });
      await load();
    } catch (err: any) {
      setInvError(err.message ?? (deliveryMethod === 'LINK' ? 'Failed to create invitation link' : 'Failed to send invitation'));
    } finally {
      setInvSubmitting(false);
    }
  };

  // ── Open form panel ─────────────────────────────────────────────────────────

  const openEdit = async (emp: HREmployeeApi) => {
    // Fetch full record so sensitive fields / document URLs are in the form
    let full = emp;
    try {
      full = await hrEmployeesApi.getFullById(emp.id);
    } catch { /* fall back to list record */ }
    setFormPanelMode('edit');
    setFormPanelEmployee(full);
    setFormPanelOpen(true);
  };

  // ── Open profile panel ──────────────────────────────────────────────────────
  const openProfile = async (emp: HREmployeeApi) => {
    setProfileEmp(emp);
    setProfileFull(null);
    setLoadingFull(true);
    try {
      const full = await hrEmployeesApi.getFullById(emp.id);
      setProfileFull(full);
    } catch { /* show partial */ }
    finally { setLoadingFull(false); }
  };

  // ── Deactivate ──────────────────────────────────────────────────────────────
  const handleDeactivate = async () => {
    if (!deactivateTarget) return;
    try {
      await hrEmployeesApi.deactivate(deactivateTarget.id);
      load();
      if (profileEmp?.id === deactivateTarget.id) {
        setProfileEmp(null); setProfileFull(null);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Deactivation failed'); }
    finally { setDeactivateTarget(null); }
  };

  // ── Delete ───────────────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await hrEmployeesApi.delete(deleteTarget.id);
      if (profileEmp?.id === deleteTarget.id) {
        setProfileEmp(null); setProfileFull(null);
      }
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Delete failed'); }
    finally { setDeleteTarget(null); setDeleting(false); }
  };

  // ── Invite & Resend Actions ────────────────────────────────────────────────
  const handleInvite = async (emp: HREmployeeApi, deliveryMethod: InvitationDeliveryMethod = 'EMAIL') => {
    if (!emp.email || !emp.email.trim()) {
      setInviteMessage({ type: 'error', text: `Cannot invite ${emp.fullName}: Employee has no registered email address.` });
      return;
    }
    if (!emp.systemRole) {
      setInviteMessage({ type: 'error', text: `Cannot invite ${emp.fullName}: Please edit the employee to assign a system role first.` });
      return;
    }

    setInvitingId(emp.id);
    setInviteMessage(null);
    try {
      const res = await hrEmployeesApi.invite(emp.id, deliveryMethod);
      setEmpList(prev => prev.map(e => e.id === emp.id ? { ...e, invitationStatus: 'PENDING' } : e));
      if (deliveryMethod === 'LINK') {
        await deliverCopiedLink(res.email, res.activationLink, `Invitation link created for ${emp.fullName}`);
      } else {
        setInviteMessage({ type: 'success', text: `Account invitation email successfully sent to ${emp.email} for ${emp.fullName}.` });
      }
    } catch (e: any) {
      setInviteMessage({ type: 'error', text: e?.message || (deliveryMethod === 'LINK' ? 'Failed to create invitation link.' : 'Failed to send invitation email.') });
    } finally {
      setInvitingId(null);
    }
  };

  const handleResendInvite = async (emp: HREmployeeApi, deliveryMethod: InvitationDeliveryMethod = 'EMAIL') => {
    setInvitingId(emp.id);
    setInviteMessage(null);
    try {
      const res = await hrEmployeesApi.resendInvite(emp.id, deliveryMethod);
      setEmpList(prev => prev.map(e => e.id === emp.id ? { ...e, invitationStatus: 'PENDING' } : e));
      if (deliveryMethod === 'LINK') {
        await deliverCopiedLink(res.email, res.activationLink, `New invitation link generated for ${emp.fullName}`);
      } else {
        setInviteMessage({ type: 'success', text: `Account invitation email successfully resent to ${emp.email} for ${emp.fullName}.` });
      }
    } catch (e: any) {
      setInviteMessage({ type: 'error', text: e?.message || (deliveryMethod === 'LINK' ? 'Failed to generate invitation link.' : 'Failed to resend invitation email.') });
    } finally {
      setInvitingId(null);
    }
  };

  const handleRevokeInvite = async (emp: HREmployeeApi) => {
    setInvitingId(emp.id);
    setInviteMessage(null);
    try {
      const res = await hrEmployeesApi.revokeInvite(emp.id);
      setEmpList(prev => prev.map(e => e.id === emp.id ? { ...e, invitationStatus: 'REVOKED' } : e));
      setInviteMessage({ type: 'success', text: res.message ?? `Invitation for ${emp.email} revoked.` });
    } catch (e: any) {
      setInviteMessage({ type: 'error', text: e?.message || 'Failed to revoke invitation.' });
    } finally {
      setInvitingId(null);
    }
  };

  const handleInviteConfirm = () => {
    if (!inviteConfirm) return;
    const { emp, action } = inviteConfirm;
    setInviteConfirm(null);
    if (action === 'revoke') handleRevokeInvite(emp);
    else handleResendInvite(emp, 'LINK');
  };

  const filterSel = 'px-3 py-2 bg-(--hover-overlay) border border-(--border-default) rounded-xl font-sans text-xs text-(--text-secondary) focus:outline-none focus:border-(--brand-gold)';

  if (loading) return <SkeletonPage />;
  if (error)   return <ErrorState variant="network" onRetry={load} description={error} />;

  const activeCount   = empList.filter(e => e.status === 'ACTIVE').length;
  const expiringCount = empList.filter(e => e.contractStatus === 'EXPIRING_SOON').length;

  return (
    <div className="space-y-6 pb-16">
      <DHPageHeader
        title="Employees"
        subtitle={`${activeCount} active · ${expiringCount} expiring contracts · ${total} total`}
        icon={<Users className="w-5 h-5" />}
        actions={
          <div className="flex gap-2">
            <SavePdfButton compact build={() => ({
              filename: 'Employees', title: 'Employees',
              subtitle: [search && `Search: ${search}`, deptFilter !== 'All' && deptFilter, statusFilter !== 'All' && statusFilter, typeFilter !== 'All' && typeFilter, roleFilter !== 'All' && roleFilter, `Page ${page}`].filter(Boolean).join(' · '),
              headers: ['Code', 'Full Name', 'Department', 'Position', 'Type', 'Status', 'Contract', 'Phone', 'Hire Date'],
              rows: empList.map(e => [e.employeeCode, e.fullName, e.department?.name, e.position,
                (EMPLOYMENT_TYPE_LABEL as Record<string, string>)[e.employmentType] ?? e.employmentType,
                (EMPLOYEE_STATUS_LABEL as Record<string, string>)[e.status] ?? e.status,
                (CONTRACT_STATUS_LABEL as Record<string, string>)[e.contractStatus] ?? e.contractStatus,
                e.phone, new Date(e.hireDate).toLocaleDateString()]),
            })} />
            <Button variant="secondary" size="sm" icon={<Download className="w-4 h-4" />}
              onClick={() => exportCsv(empList)}>
              Export
            </Button>
            <Button 
              variant="primary" 
              size="md"
              onClick={openInvitePanel}>
              <Send className="w-4 h-4 mr-2" />
              Invite New Staff
            </Button>
          </div>
        }
      />

      {/* ── Filters ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input icon={<Search className="w-4 h-4" />}
            placeholder="Search by name, ID, position, or email…"
            value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <div className="flex gap-2 flex-wrap">
          <select value={deptFilter} onChange={e => { setDeptFilter(e.target.value); setPage(1); }} className={filterSel}>
            <option value="All">All Depts</option>
            {depts.map(d => <option key={d.id} value={d.id}>{d.name.split(' ')[0]}</option>)}
          </select>
          <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }} className={filterSel}>
            {['All','ACTIVE','PENDING','ON_LEAVE','INACTIVE','TERMINATED'].map(s => (
              <option key={s} value={s}>{s === 'All' ? 'All Status' : (EMPLOYEE_STATUS_LABEL as Record<string,string>)[s] ?? s}</option>
            ))}
          </select>
          <select value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(1); }} className={filterSel}>
            {['All','FULL_TIME','PART_TIME','CONTRACT','INTERN'].map(t => (
              <option key={t} value={t}>{t === 'All' ? 'All Types' : (EMPLOYMENT_TYPE_LABEL as Record<string,string>)[t] ?? t}</option>
            ))}
          </select>
          <select value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setPage(1); }} className={filterSel}>
            {['All','INSTRUCTOR','DEPARTMENT_HEAD','REGISTRAR','FINANCE_OFFICER','HR_OFFICER'].map(r => (
              <option key={r} value={r}>{r === 'All' ? 'All Roles' : r.replace('_', ' ')}</option>
            ))}
          </select>
        </div>
      </div>

      {/* ── Invite Feedback Toast/Banner ───────────────────────────────── */}
      {inviteMessage && (
        <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs font-sans transition-all ${
          inviteMessage.type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
            : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
        }`}>
          <div className="flex items-center gap-2">
            {inviteMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{inviteMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setInviteMessage(null)}
            className="text-(--text-faint) hover:text-(--text-primary) text-xs px-2 py-0.5 rounded-lg hover:bg-(--hover-overlay) transition-colors"
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Table ───────────────────────────────────────────────────────── */}
      <div className="overflow-x-auto border border-(--border-default) rounded-2xl bg-(--hover-overlay) backdrop-blur-xl">
        <table className="w-full text-left text-xs sm:text-sm font-sans min-w-[960px]">
          <thead className="bg-(--hover-overlay) border-b border-(--border-default)">
            <tr>
              {['Employee','Department','Position / Role','Type','Contract','Status','Actions'].map(h => (
                <th key={h} className="px-4 py-3.5 font-mono text-[11px] uppercase tracking-wider text-(--text-muted) font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-(--border-subtle)">
            {empList.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-16 text-(--text-faint) font-sans text-sm">
                  No employees match your filters.
                </td>
              </tr>
            ) : empList.map(emp => (
              <motion.tr key={emp.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                className="hover:bg-(--hover-overlay) transition-colors">
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <img src={emp.avatarUrl ?? '/tigist.png'} alt={emp.fullName}
                        className="w-9 h-9 rounded-full object-cover border border-(--border-default)" />
                      <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-(--bg-base) ${
                        emp.status === 'ACTIVE'   ? 'bg-(--status-success)'  :
                        emp.status === 'ON_LEAVE' ? 'bg-(--status-warning)'  : 'bg-(--active-overlay)'
                      }`} />
                    </div>
                    <div>
                      <p className="font-semibold text-(--text-primary) text-xs">{emp.fullName}</p>
                      <p className="font-mono text-[10px] text-(--text-faint)">{emp.employeeCode}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3.5 text-(--text-secondary) text-xs truncate max-w-[120px]">
                  {emp.department?.name.split('&')[0].trim()}
                </td>
                <td className="px-4 py-3.5">
                  <div className="space-y-1">
                    {emp.position && emp.position !== 'Staff Member' && (
                      <p className="text-(--text-secondary) text-xs truncate max-w-[160px] font-medium">{emp.position}</p>
                    )}
                    {emp.systemRole && (
                      <Badge 
                        variant={
                          emp.systemRole === 'DEPARTMENT_HEAD' ? 'gold' :
                          emp.systemRole === 'INSTRUCTOR' ? 'amber' :
                          emp.systemRole === 'REGISTRAR' ? 'emerald' :
                          emp.systemRole === 'HR_OFFICER' ? 'glass' :
                          emp.systemRole === 'FINANCE_OFFICER' ? 'glass' : 'glass'
                        }
                        className="text-[9px] font-semibold"
                      >
                        {emp.systemRole.replace(/_/g, ' ')}
                      </Badge>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3.5">
                  <Badge 
                    variant={
                      emp.employmentType === 'FULL_TIME' ? 'emerald' :
                      emp.employmentType === 'PART_TIME' ? 'amber' :
                      emp.employmentType === 'CONTRACT' ? 'glass' : 'glass'
                    }
                    className="text-[10px] font-medium"
                  >
                    {(EMPLOYMENT_TYPE_LABEL as Record<string,string>)[emp.employmentType] ?? emp.employmentType}
                  </Badge>
                </td>
                <td className="px-4 py-3.5">{contractBadge(emp.contractStatus)}</td>
                <td className="px-4 py-3.5">{statusBadge(emp.status)}</td>
                <td className="px-4 py-3.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Invite Button / Status */}
                    {(() => {
                      const isInviting = invitingId === emp.id;
                      const status = emp.invitationStatus ?? 'NONE';

                      if (status === 'ACCEPTED') {
                        return (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 rounded-lg"
                            title="Account Activated & Active"
                          >
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            Active
                          </span>
                        );
                      }

                      if (status === 'PENDING') {
                        return (
                          <div className="inline-flex items-center gap-1">
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-(--brand-gold) bg-(--brand-gold)/10 border border-(--brand-gold)/20 px-2 py-1 rounded-lg"
                              title="Invitation sent and pending account activation"
                            >
                              <Check className="w-3 h-3 text-(--brand-gold)" />
                              Invited
                            </span>
                            <button
                              type="button"
                              title="Resend account invitation email"
                              onClick={() => handleResendInvite(emp)}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-medium text-(--text-muted) hover:text-(--brand-gold) hover:bg-(--hover-overlay) px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              {isInviting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCw className="w-3 h-3" />}
                              <span className="hidden xl:inline">Resend</span>
                            </button>
                            <button
                              type="button"
                              title="Generate and copy a new invitation link (no email)"
                              onClick={() => setInviteConfirm({ emp, action: 'copyLink' })}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-medium text-(--text-muted) hover:text-(--brand-gold) hover:bg-(--hover-overlay) px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              <Link2 className="w-3 h-3" />
                              <span className="hidden xl:inline">Copy Link</span>
                            </button>
                            <button
                              type="button"
                              title="Revoke pending invitation"
                              onClick={() => setInviteConfirm({ emp, action: 'revoke' })}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-medium text-(--text-muted) hover:text-(--status-danger) hover:bg-(--status-danger-bg) px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              <Ban className="w-3 h-3" />
                              <span className="hidden xl:inline">Revoke</span>
                            </button>
                          </div>
                        );
                      }

                      if (status === 'EXPIRED') {
                        return (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Invitation link expired. Click to resend."
                              onClick={() => handleResendInvite(emp)}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/20 px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              {isInviting ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCw className="w-3 h-3" />}
                              Resend Invite
                            </button>
                            <button
                              type="button"
                              title="Generate and copy a new invitation link (no email)"
                              onClick={() => handleResendInvite(emp, 'LINK')}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-medium text-(--text-muted) hover:text-(--brand-gold) hover:bg-(--hover-overlay) px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              <Link2 className="w-3 h-3" />
                              <span className="hidden xl:inline">Copy Link</span>
                            </button>
                          </div>
                        );
                      }

                      // 'NONE' (not invited yet) or 'REVOKED' — both can be (re-)invited
                      return (
                        <div className="inline-flex items-center gap-1">
                        {status === 'REVOKED' && (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-(--text-muted) bg-(--hover-overlay) border border-(--border-default) px-2 py-1 rounded-lg"
                            title="The last invitation was revoked"
                          >
                            <Ban className="w-3 h-3" />
                            Revoked
                          </span>
                        )}
                        <button
                          type="button"
                          title={emp.systemRole ? "Send Harmony College account invitation" : "Edit employee to assign a system role before inviting"}
                          onClick={() => handleInvite(emp)}
                          disabled={isInviting}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-(--brand-gold) hover:text-(--text-primary) bg-(--brand-gold)/10 hover:bg-(--brand-gold)/25 border border-(--brand-gold)/30 px-2.5 py-1 rounded-lg transition-all shadow-xs disabled:opacity-50"
                        >
                          {isInviting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                          Invite
                        </button>
                            <button
                              type="button"
                              title="Create and copy an invitation link (no email)"
                              onClick={() => handleInvite(emp, 'LINK')}
                              disabled={isInviting}
                              className="inline-flex items-center gap-1 text-xs font-medium text-(--text-muted) hover:text-(--brand-gold) hover:bg-(--hover-overlay) px-2 py-1 rounded-lg transition-colors disabled:opacity-50"
                            >
                              <Link2 className="w-3 h-3" />
                              <span className="hidden xl:inline">Copy Link</span>
                            </button>
                        </div>
                      );
                    })()}

                    <button title="View Profile" onClick={() => openProfile(emp)}
                      className="p-1.5 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted) hover:text-(--text-primary) transition-colors">
                      <Eye className="w-4 h-4" />
                    </button>
                    <button title="Edit Employee" onClick={() => openEdit(emp)}
                      className="p-1.5 rounded-lg hover:bg-(--hover-overlay) text-(--text-muted) hover:text-(--brand-gold) transition-colors">
                      <Edit className="w-4 h-4" />
                    </button>
                    {emp.status === 'ACTIVE' && (
                      <button title="Deactivate" onClick={() => setDeactivateTarget(emp)}
                        className="p-1.5 rounded-lg hover:bg-(--status-danger-bg) text-(--text-muted) hover:text-(--status-danger) transition-colors">
                        <UserX className="w-4 h-4" />
                      </button>
                    )}
                    <button title="Delete Employee" onClick={() => setDeleteTarget(emp)}
                      className="p-1.5 rounded-lg hover:bg-red-500/15 text-(--text-muted) hover:text-red-500 transition-colors">
                      <Trash2 className="w-4 h-4" />
                    </button>
                    {emp.contractStatus === 'EXPIRING_SOON' && (
                      <span title="Contract expiring soon" aria-label="Contract expiring soon">
                        <AlertTriangle className="w-4 h-4 text-(--status-warning)" />
                      </span>
                    )}
                  </div>
                </td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Pagination ──────────────────────────────────────────────────── */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="font-sans text-xs text-(--text-faint)">
            {total} employee{total !== 1 ? 's' : ''} · Page {page} of {totalPages}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm"
              onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
              Previous
            </Button>
            <Button variant="secondary" size="sm"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}>
              Next
            </Button>
          </div>
        </div>
      )}

      {/* ── Shared Employee Form SlidePanel (create + edit) ─────────────── */}
      <EmployeeFormPanel
        isOpen={formPanelOpen}
        onClose={() => setFormPanelOpen(false)}
        mode={formPanelMode}
        employee={formPanelEmployee}
        onSuccess={() => { setFormPanelOpen(false); load(); }}
      />

      {/* ── Invite Staff SlidePanel ──────────────────────────────────────── */}
      <SlidePanel
        isOpen={invitePanelOpen}
        onClose={() => setInvitePanelOpen(false)}
        title="Invite Staff Member"
        subtitle="Send a secure email invitation to a new staff member"
        width="max-w-2xl"
      >
        <form onSubmit={handleInviteStaff} className="px-6 py-5 space-y-4 font-sans text-xs">
          {/* Info banner */}
          <div className="p-3 bg-(--brand-gold)/10 border border-(--brand-gold)/20 rounded-xl text-(--brand-gold) flex items-center gap-2">
            <Send className="w-4 h-4 shrink-0" />
            <span>The staff member will receive a secure email link to set their own password and activate their account.</span>
          </div>

          {invError && <InlineError message={invError} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name *"
              required
              value={invForm.fullName}
              onChange={e => {
                const val = e.target.value;
                // Smart formatting: capitalize when space is pressed (word completed)
                const formatted = val.endsWith(' ') ? formatFullName(val) : val;
                setInvForm({ ...invForm, fullName: formatted });
              }}
              onBlur={() => {
                // Final cleanup on blur
                if (invForm.fullName) {
                  setInvForm({ ...invForm, fullName: formatFullName(invForm.fullName) });
                }
              }}
              placeholder="e.g. Dr. Almaz Worku"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Email Address *"
              type="email"
              required
              value={invForm.email}
              onChange={e => setInvForm({ ...invForm, email: e.target.value })}
              placeholder="almaz@harmony.edu.et"
            />
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">
                Phone Number *
                {invForm.phone && (
                  <span className={`ml-2 text-[10px] ${
                    validateEthiopianPhone(invForm.phone) 
                      ? 'text-emerald-500' 
                      : 'text-amber-500'
                  }`}>
                    {validateEthiopianPhone(invForm.phone) ? '✓ Valid' : 'Invalid format'}
                  </span>
                )}
              </label>
              <Input
                required
                value={invForm.phone}
                onChange={e => setInvForm({ ...invForm, phone: formatEthiopianPhone(e.target.value) })}
                placeholder="+251 9XXXXXXXX or 09XXXXXXXX"
                className={invForm.phone && !validateEthiopianPhone(invForm.phone) ? 'border-amber-500' : ''}
              />
              {invForm.phone && !validateEthiopianPhone(invForm.phone) && (
                <p className="text-[10px] text-amber-500 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  Must be +251 9XXXXXXXX or 09XXXXXXXX format
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">
                National ID
                {invForm.nationalId && (
                  <span className={`ml-2 text-[10px] ${
                    validateNationalId(invForm.nationalId) 
                      ? 'text-emerald-500' 
                      : 'text-amber-500'
                  }`}>
                    {invForm.nationalId.replace(/\D/g, '').length}/16 digits
                    {validateNationalId(invForm.nationalId) && ' ✓'}
                  </span>
                )}
              </label>
              <Input
                value={invForm.nationalId}
                onChange={e => setInvForm({ ...invForm, nationalId: formatNationalId(e.target.value) })}
                placeholder="16-digit National ID"
                className={invForm.nationalId && !validateNationalId(invForm.nationalId) ? 'border-amber-500' : ''}
              />
              {invForm.nationalId && !validateNationalId(invForm.nationalId) && (
                <p className="text-[10px] text-amber-500 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  {16 - invForm.nationalId.replace(/\D/g, '').length} more digits needed
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">Staff Role *</label>
              <select
                value={invForm.role}
                onChange={e => {
                  const newRole = e.target.value;
                  const isAcad = newRole === 'INSTRUCTOR' || newRole === 'DEPARTMENT_HEAD';
                  setInvForm(f => ({
                    ...f,
                    role: newRole,
                    // Reset departmentId whenever role type changes
                    departmentId: isAcad ? (f.departmentId || acadDepts[0]?.id || '') : (depts[0]?.id || ''),
                  }));
                }}
                className="w-full px-3 py-2 bg-(--bg-card-solid) border border-(--border-default) rounded-xl text-xs text-(--text-primary) focus:outline-none focus:border-(--brand-gold)"
              >
                {HR_INVITE_ROLES.map(r => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
              </select>
            </div>
          </div>

          {(invForm.role === 'INSTRUCTOR' || invForm.role === 'DEPARTMENT_HEAD') ? (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">Academic Department *</label>
              <select
                value={invForm.departmentId}
                onChange={e => setInvForm({ ...invForm, departmentId: e.target.value })}
                className="w-full px-3 py-2 bg-(--bg-card-solid) border border-(--border-default) rounded-xl text-xs text-(--text-primary) focus:outline-none focus:border-(--brand-gold)"
                required
              >
                <option value="">-- Select Department --</option>
                {acadDepts.map(d => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
          ) : (
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">HR Department *</label>
              <select
                value={invForm.departmentId}
                onChange={e => setInvForm({ ...invForm, departmentId: e.target.value })}
                className="w-full px-3 py-2 bg-(--bg-card-solid) border border-(--border-default) rounded-xl text-xs text-(--text-primary) focus:outline-none focus:border-(--brand-gold)"
                required
              >
                <option value="">-- Select Department --</option>
                {depts.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">Gender</label>
              <select
                value={invForm.gender}
                onChange={e => setInvForm({ ...invForm, gender: e.target.value })}
                className="w-full px-3 py-2 bg-(--bg-card-solid) border border-(--border-default) rounded-xl text-xs text-(--text-primary)"
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-(--text-secondary)">Employment Type</label>
              <select
                value={invForm.employmentType}
                onChange={e => setInvForm({ ...invForm, employmentType: e.target.value })}
                className="w-full px-3 py-2 bg-(--bg-card-solid) border border-(--border-default) rounded-xl text-xs text-(--text-primary)"
              >
                <option value="FULL_TIME">Full-Time</option>
                <option value="PART_TIME">Part-Time</option>
                <option value="CONTRACT">Contract</option>
                <option value="INTERN">Intern</option>
              </select>
            </div>
            <Input
              label="Hire / Start Date"
              type="date"
              value={invForm.hireDate}
              onChange={e => setInvForm({ ...invForm, hireDate: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                Education / Qualifications
              </label>
              <select
                value={invForm.education}
                onChange={e => setInvForm({ ...invForm, education: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-default)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-gold)]/40"
              >
                <option value="">Select qualification...</option>
                <option value="Diploma">Diploma</option>
                <option value="Degree">Degree</option>
                <option value="Master's degrees">Master's degrees</option>
                <option value="PhD">PhD</option>
              </select>
            </div>
            <Input
              label="Years of Experience"
              type="number"
              value={invForm.experienceYears}
              onChange={e => setInvForm({ ...invForm, experienceYears: e.target.value })}
              placeholder="0"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Basic Salary (ETB) *"
              type="number"
              required
              value={invForm.basicSalary}
              onChange={e => setInvForm({ ...invForm, basicSalary: e.target.value })}
            />
            <Input
              label="Bank Account Number"
              value={invForm.bankAccount}
              onChange={e => setInvForm({ ...invForm, bankAccount: e.target.value })}
              placeholder="e.g. 1000012345678"
            />
          </div>

          <div className="border-t border-(--border-subtle) pt-3">
            <h4 className="text-xs font-semibold text-(--text-primary) mb-3">Emergency Contact Information</h4>
            <div className="grid grid-cols-3 gap-3">
              <Input
                label="Contact Name"
                value={invForm.emergencyName}
                onChange={e => setInvForm({ ...invForm, emergencyName: e.target.value })}
                placeholder="e.g. Almaz Bekele"
              />
              <div className="space-y-1">
                <label className="text-xs font-semibold text-(--text-secondary)">
                  Contact Phone
                  {invForm.emergencyPhone && (
                    <span className={`ml-2 text-[10px] ${
                      validateEthiopianPhone(invForm.emergencyPhone) 
                        ? 'text-emerald-500' 
                        : 'text-amber-500'
                    }`}>
                      {validateEthiopianPhone(invForm.emergencyPhone) ? '✓ Valid' : 'Invalid format'}
                    </span>
                  )}
                </label>
                <Input
                  value={invForm.emergencyPhone}
                  onChange={e => setInvForm({ ...invForm, emergencyPhone: formatEthiopianPhone(e.target.value) })}
                  placeholder="+251 9XXXXXXXX or 09XXXXXXXX"
                  className={invForm.emergencyPhone && !validateEthiopianPhone(invForm.emergencyPhone) ? 'border-amber-500' : ''}
                />
                {invForm.emergencyPhone && !validateEthiopianPhone(invForm.emergencyPhone) && (
                  <p className="text-[10px] text-amber-500 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Must be +251 9XXXXXXXX or 09XXXXXXXX format
                  </p>
                )}
              </div>
              <Input
                label="Relationship"
                value={invForm.emergencyRelation}
                onChange={e => setInvForm({ ...invForm, emergencyRelation: e.target.value })}
                placeholder="e.g. Spouse, Sibling"
              />
            </div>
          </div>

          <div className="flex gap-3 pt-2 border-t border-(--border-subtle)">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => setInvitePanelOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              icon={<Link2 className="w-3.5 h-3.5" />}
              disabled={invSubmitting}
              onClick={() => submitInviteStaff('LINK')}
            >
              Copy Invitation Link
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="flex-1"
              icon={<Send className="w-3.5 h-3.5" />}
              disabled={invSubmitting}
            >
              {invSubmitting ? 'Working…' : 'Send Email Invitation'}
            </Button>
          </div>
        </form>
      </SlidePanel>

      {/* ── Profile SlidePanel ──────────────────────────────────────────── */}
      <SlidePanel
        isOpen={!!profileEmp}
        onClose={() => { setProfileEmp(null); setProfileFull(null); }}
        title={profileEmp?.fullName ?? ''}
        subtitle="Employee Profile"
        width="max-w-2xl"
      >
        {profileEmp && (() => {
          const emp = profileFull ?? profileEmp;
          return (
            <div className="space-y-5 text-sm font-sans px-6 py-5">
              {/* Header */}
              <div className="flex items-center gap-4">
                <img src={emp.avatarUrl ?? '/tigist.png'} alt={emp.fullName}
                  className="w-16 h-16 rounded-2xl object-cover border-2 border-(--border-default)" />
                <div className="flex-1">
                  <p className="font-sans text-base font-bold text-(--text-primary)">{emp.position}</p>
                  <p className="font-sans text-xs text-(--text-muted) mt-0.5">{emp.department?.name}</p>
                  <div className="flex gap-2 mt-1.5 flex-wrap">
                    {statusBadge(emp.status)}
                    {contractBadge(emp.contractStatus)}
                    {emp.systemRole && (
                      <Badge variant="glass" className="text-[10px]">{emp.systemRole.replace('_', ' ')}</Badge>
                    )}
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => openEdit(emp)}>
                  <Edit className="w-3.5 h-3.5" />
                </Button>
              </div>

              {/* Employment grid */}
              <div className="grid grid-cols-2 gap-3">
                {([
                  ['Employee ID',    emp.employeeCode],
                  ['Hire Date',      new Date(emp.hireDate).toLocaleDateString()],
                  ['Type',           (EMPLOYMENT_TYPE_LABEL as Record<string,string>)[emp.employmentType] ?? emp.employmentType],
                  ['Education',      emp.education ?? '—'],
                  ['Experience',     `${emp.experienceYears} yr${emp.experienceYears !== 1 ? 's' : ''}`],
                  ['Contract End',   emp.contractEndDate ? new Date(emp.contractEndDate).toLocaleDateString() : 'Permanent'],
                ] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint)">{k}</p>
                    <p className="text-(--text-secondary) text-xs mt-1">{v}</p>
                  </div>
                ))}
              </div>

              {/* Salary (masked) */}
              <div className="grid grid-cols-3 gap-3">
                {([
                  ['Basic Salary',   `ETB ${emp.basicSalary.toLocaleString()}`],
                  ['Allowances',     `ETB ${emp.allowances.toLocaleString()}`],
                  ['Gross Monthly',  `ETB ${(emp.basicSalary + emp.allowances).toLocaleString()}`],
                ] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint)">{k}</p>
                    <MaskedField value={v} />
                  </div>
                ))}
              </div>

              {/* Sensitive fields — only when full record loaded */}
              {loadingFull && <p className="text-xs text-(--text-faint) animate-pulse">Loading details…</p>}
              {profileFull && (
                <>
                  {(profileFull.nationalId || profileFull.bankAccount || profileFull.taxNumber) && (
                    <div className="grid grid-cols-3 gap-3">
                      {profileFull.nationalId  && <div className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)"><p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint)">National ID</p><MaskedField value={profileFull.nationalId} /></div>}
                      {profileFull.bankAccount && <div className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)"><p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint)">Bank Account</p><MaskedField value={profileFull.bankAccount} /></div>}
                      {profileFull.taxNumber   && <div className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)"><p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint)">Tax Number</p><MaskedField value={profileFull.taxNumber} /></div>}
                    </div>
                  )}
                  {/* Document quick-links */}
                  {(profileFull.certificateUrl || profileFull.faydaIdUrl) && (
                    <div className="grid grid-cols-2 gap-3">
                      {profileFull.certificateUrl && (
                        <a href={profileFull.certificateUrl} target="_blank" rel="noopener noreferrer"
                          className="flex items-center gap-2 p-3 bg-(--hover-overlay) border border-(--border-subtle) rounded-xl hover:border-(--brand-gold)/40 transition-colors text-xs text-(--brand-gold) font-semibold">
                          📄 Certificate
                        </a>
                      )}
                      {profileFull.faydaIdUrl && (
                        <a href={profileFull.faydaIdUrl} target="_blank" rel="noopener noreferrer"
                          className="flex items-center gap-2 p-3 bg-(--hover-overlay) border border-(--border-subtle) rounded-xl hover:border-(--brand-gold)/40 transition-colors text-xs text-(--brand-gold) font-semibold">
                          🪪 Fayda ID
                        </a>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Emergency contact */}
              {emp.emergencyName && (
                <div className="p-3 bg-(--hover-overlay) rounded-xl border border-(--border-subtle)">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-(--text-faint) mb-1">Emergency Contact</p>
                  <div className="flex items-center gap-4 text-xs text-(--text-secondary) flex-wrap">
                    <span className="font-semibold text-(--text-primary)">{emp.emergencyName}</span>
                    {emp.emergencyRelation && <><span>·</span><span>{emp.emergencyRelation}</span></>}
                    {emp.emergencyPhone    && <><span>·</span><span className="font-mono">{emp.emergencyPhone}</span></>}
                  </div>
                </div>
              )}

              {/* Contact */}
              <div className="flex items-center gap-4 text-xs text-(--text-secondary) flex-wrap">
                <span className="flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-(--text-faint)" />{emp.email}
                </span>
                {emp.phone && (
                  <span className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-(--text-faint)" />
                    <span className="font-mono">{emp.phone}</span>
                  </span>
                )}
              </div>
            </div>
          );
        })()}
      </SlidePanel>

      {/* ── Invitation link fallback & confirmations ─────────────────────── */}
      <InvitationLinkModal
        invitation={linkFallback}
        onClose={() => setLinkFallback(null)}
        onCopied={ok => setInviteMessage(ok
          ? { type: 'success', text: 'Invitation link copied to clipboard.' }
          : { type: 'error', text: 'Could not access the clipboard — select the link and copy it manually.' })}
      />
      <ConfirmModal
        isOpen={!!inviteConfirm}
        onClose={() => setInviteConfirm(null)}
        onConfirm={handleInviteConfirm}
        title={inviteConfirm?.action === 'revoke' ? 'Revoke Invitation' : 'Generate New Invitation Link'}
        message={inviteConfirm
          ? inviteConfirm.action === 'revoke'
            ? `Revoke the pending invitation for ${inviteConfirm.emp.fullName} (${inviteConfirm.emp.email})? Their link will stop working.`
            : `Generate a new invitation link for ${inviteConfirm.emp.fullName} (${inviteConfirm.emp.email}) and copy it to your clipboard?`
          : ''}
        warning={inviteConfirm?.action === 'copyLink' ? 'The previous link stops working immediately. No email is sent.' : undefined}
        icon={inviteConfirm?.action === 'revoke' ? <Ban className="w-6 h-6" /> : <Link2 className="w-6 h-6" />}
        variant={inviteConfirm?.action === 'revoke' ? 'danger' : 'warning'}
        confirmLabel={inviteConfirm?.action === 'revoke' ? 'Revoke' : 'Generate & Copy'}
      />

      {/* ── Deactivate Confirm ──────────────────────────────────────────── */}
      <ConfirmModal
        isOpen={!!deactivateTarget}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={handleDeactivate}
        title="Deactivate Employee"
        message={`This will set ${deactivateTarget?.fullName} to Inactive and revoke system access. All historical records are preserved.`}
        icon={<UserX className="w-6 h-6" />}
        variant="danger"
        confirmLabel="Confirm Deactivate"
      />

      {/* ── Delete Confirm ───────────────────────────────────────────────── */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Employee"
        message={`Permanently delete ${deleteTarget?.fullName}? This cannot be undone — all records will be removed from the system.`}
        icon={<Trash2 className="w-6 h-6" />}
        variant="danger"
        confirmLabel={deleting ? 'Deleting…' : 'Delete Permanently'}
      />
    </div>
  );
};
