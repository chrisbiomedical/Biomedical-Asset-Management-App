import { useState } from 'react';
import { Check, Pencil, Plus, Search, Shield, Trash2, UserCheck, X } from 'lucide-react';
import { DEPARTMENTS } from '../data/mockData';
import type { BioTrackUser, Permission, UserRole } from '../types/biotrack';
import { filterUsers, hasPermission } from '../utils/biotrackLogic';

interface UsersViewProps {
  users: BioTrackUser[];
  currentUser: BioTrackUser;
  isCloudAuthenticated?: boolean;
  onSwitchUser: (userId: string) => void;
  onAddUser: (user: BioTrackUser) => void;
  onToggleUserActive: (userId: string) => void;
  onUpdateUserRole?: (userId: string, nextRole: UserRole) => void;
  onUpdateUserProfile?: (user: BioTrackUser) => void;
  onDeleteUser?: (userId: string) => void;
}

const ROLES: UserRole[] = [
  'Administrator',
  'Biomedical Engineer',
  'Supervisor',
  'Department User',
];

const PERMISSION_LABELS: Array<{ key: Permission; label: string }> = [
  { key: 'manage_assets', label: 'Add / Edit Equipment' },
  { key: 'delete_assets', label: 'Delete Equipment' },
  { key: 'assign_engineer', label: 'Assign Machines to Engineers' },
  { key: 'order_parts', label: 'Order Spare Parts & Call OEM' },
  { key: 'schedule_pm', label: 'Schedule PMs' },
  { key: 'execute_pm', label: 'Execute PM Checklists' },
  { key: 'report_breakdown', label: 'Report Breakdowns' },
  { key: 'resolve_breakdown', label: 'Diagnose & Resolve Repairs' },
  { key: 'manage_calibration', label: 'Log Calibrations' },
  { key: 'manage_contracts', label: 'Manage Warranty & AMC' },
  { key: 'export_reports', label: 'Export Excel / PDF Reports' },
  { key: 'manage_users', label: 'Manage Users & Roles' },
];

export function UsersView({
  users,
  currentUser,
  isCloudAuthenticated = false,
  onSwitchUser,
  onAddUser,
  onToggleUserActive,
  onUpdateUserRole,
  onUpdateUserProfile,
  onDeleteUser,
}: UsersViewProps) {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | UserRole>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<BioTrackUser | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('Biomedical Engineer');
  const [department, setDepartment] = useState('Biomedical Engineering');
  const [specialty, setSpecialty] = useState('');

  const canManageUsers = hasPermission(currentUser.role, 'manage_users');
  const filteredUsers = filterUsers(users, query, roleFilter);

  const openAddModal = () => {
    setEditingUser(null);
    setName('');
    setEmail('');
    setRole('Biomedical Engineer');
    setDepartment('Biomedical Engineering');
    setSpecialty('');
    setModalOpen(true);
  };

  const openEditModal = (user: BioTrackUser) => {
    setEditingUser(user);
    setName(user.name);
    setEmail(user.email);
    setRole(user.role);
    setDepartment(user.department);
    setSpecialty(user.specialty);
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingUser && onUpdateUserProfile) {
      onUpdateUserProfile({
        ...editingUser,
        name: name.trim(),
        role,
        department,
        specialty: specialty.trim() || role,
      });
      setModalOpen(false);
      setEditingUser(null);
      return;
    }

    if (!email.trim()) return;
    onAddUser({
      id: `usr-${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      role,
      department,
      specialty: specialty.trim() || role,
      active: true,
    });
    setModalOpen(false);
    setName('');
    setEmail('');
    setSpecialty('');
  };

  return (
    <div className="space-y-6">
      {/* Staff Directory */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Hospital Engineering & Clinical Users
            </h2>
            <p className="text-xs text-slate-500">
              Signed in as <strong>{currentUser.name}</strong> ({currentUser.role})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px]">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, dept, or specialty..."
                aria-label="Search hospital users"
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'All' | UserRole)}
              aria-label="Filter users by role"
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700 focus:border-teal-700 focus:outline-none"
            >
              <option value="All">All Roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {canManageUsers && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add User
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">User</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Department & Specialty</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredUsers.map((u) => {
                const isCurrent = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{u.name}</div>
                      <div className="font-mono text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                      {canManageUsers && !isCurrent && onUpdateUserRole ? (
                        <select
                          aria-label={`Change role for ${u.name}`}
                          value={u.role}
                          onChange={(e) => onUpdateUserRole(u.id, e.target.value as UserRole)}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        u.role
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      <div>{u.department}</div>
                      <div className="text-slate-400">{u.specialty}</div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          u.active ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {u.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {!isCloudAuthenticated && u.active && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => onSwitchUser(u.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            Switch Operator
                          </button>
                        )}
                        {isCurrent && (
                          <span className="text-xs font-medium text-slate-500">Current Operator</span>
                        )}
                        {canManageUsers && onUpdateUserProfile && (
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            aria-label={`Edit user ${u.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {canManageUsers && !isCurrent && (
                          <button
                            type="button"
                            onClick={() => onToggleUserActive(u.id)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            {u.active ? 'Suspend' : 'Activate'}
                          </button>
                        )}
                        {canManageUsers && !isCurrent && onDeleteUser && (
                          <button
                            type="button"
                            onClick={() => onDeleteUser(u.id)}
                            aria-label={`Delete user ${u.name}`}
                            className="p-1.5 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center text-sm text-slate-500">
                    No staff users match the current search or role filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Role-Based Access Control Matrix */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <Shield className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Role-Based Access Control Matrix
            </h2>
            <p className="text-xs text-slate-500">
              Permissions enforced across inventory, maintenance, calibration, contracts, and exports
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="py-2.5 px-4">Capability</th>
                {ROLES.map((r) => (
                  <th key={r} className="py-2.5 px-4 text-center">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PERMISSION_LABELS.map((perm) => (
                <tr key={perm.key} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-medium text-slate-800">{perm.label}</td>
                  {ROLES.map((r) => {
                    const allowed = hasPermission(r, perm.key);
                    return (
                      <td key={r} className="py-2.5 px-4 text-center">
                        {allowed ? (
                          <Check
                            className="h-4 w-4 text-emerald-700 inline-block"
                            aria-label={`${r}: allowed`}
                          />
                        ) : (
                          <span className="text-slate-300" aria-label={`${r}: restricted`}>
                            —
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-user-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="add-user-title" className="text-base font-semibold text-slate-900">
                {editingUser ? `Edit Staff Profile — ${editingUser.name}` : 'Add System User'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingUser(null);
                }}
                aria-label="Close add user modal"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="usr-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Hospital Email *
                </label>
                <input
                  id="usr-email"
                  type="email"
                  required={!editingUser}
                  disabled={Boolean(editingUser)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-500 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700 mb-1">
                    Access Role
                  </label>
                  <select
                    id="usr-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:border-teal-700 focus:outline-none"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="usr-dept" className="block text-xs font-medium text-slate-700 mb-1">
                    Department
                  </label>
                  <select
                    id="usr-dept"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:border-teal-700 focus:outline-none"
                  >
                    <option value="Biomedical Engineering">Biomedical Engineering</option>
                    <option value="Clinical Administration">Clinical Administration</option>
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="usr-spec" className="block text-xs font-medium text-slate-700 mb-1">
                  Title / Specialty
                </label>
                <input
                  id="usr-spec"
                  type="text"
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="e.g. Imaging & Ultrasound Specialist"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditingUser(null);
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800"
                >
                  {editingUser ? 'Save Profile' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
