'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'react-toastify';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ElectionOrganizerVerificationReview from '@/components/admin/ElectionOrganizerVerificationReview';

const initialForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  password: '',
  role: 'admin',
};

const initialEditForm = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
};

function displayDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function displayDateTime(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [editForm, setEditForm] = useState(initialEditForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [actingId, setActingId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loginFilter, setLoginFilter] = useState('all');
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });
  const [currentUserId, setCurrentUserId] = useState('');
  const [currentUserRole, setCurrentUserRole] = useState('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [deleteTargets, setDeleteTargets] = useState([]);
  const [deleteCode, setDeleteCode] = useState('');
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [sendingDeleteOtp, setSendingDeleteOtp] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const selectableUserIds =
    currentUserRole === 'superadmin'
      ? users
          .filter((user) => String(user._id) !== currentUserId)
          .map((user) => String(user._id))
      : [];
  const allUsersSelected =
    selectableUserIds.length > 0 &&
    selectableUserIds.every((userId) => selectedUserIds.includes(userId));

  const loadUsers = useCallback(async (requestedPage = 1) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(requestedPage),
        pageSize: String(pageSize),
      });
      if (search) params.set('q', search);
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (loginFilter !== 'all') params.set('login', loginFilter);
      const response = await fetch(`/api/admin/users?${params}`, {
        cache: 'no-store',
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.message || 'Unable to load users');
        return;
      }
      setUsers(Array.isArray(data.users) ? data.users : []);
      setPagination(data.pagination || {
        page: requestedPage,
        pageSize,
        total: data.users?.length || 0,
        totalPages: 1,
      });
      if (data.pagination?.page) setPage(data.pagination.page);
      setCurrentUserId(String(data.currentUserId || ''));
      setCurrentUserRole(String(data.currentUserRole || '').toLowerCase());
    } catch {
      setError('Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, [loginFilter, pageSize, roleFilter, search, statusFilter]);

  useEffect(() => {
    loadUsers(page);
  }, [loadUsers, page]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timeout);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [roleFilter, statusFilter, loginFilter]);

  useEffect(() => {
    setSelectedUserIds([]);
  }, [page, pageSize, search, roleFilter, statusFilter, loginFilter]);

  const reportMutationError = (message) => {
    setError(message);
    toast.error(message);
  };
  const reportMutationSuccess = (message, warning = false) => {
    setFeedback(message);
    if (warning) toast.warning(message);
    else toast.success(message);
  };

  const createUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const response = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        reportMutationError(data.message || 'Unable to create user');
        return;
      }
      reportMutationSuccess(
        data.mailSent === false
          ? 'User created, but the account notification email could not be sent.'
          : data.message || 'User created successfully.',
        data.mailSent === false
      );
      setForm(initialForm);
      setCreateDialogOpen(false);
      setPage(1);
      await loadUsers(1);
    } catch {
      reportMutationError('Unable to create user.');
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (user) => {
    const nextStatus =
      String(user.status || '').toLowerCase() === 'suspended'
        ? 'active'
        : 'suspended';
    const action = nextStatus === 'suspended' ? 'suspend' : 'activate';

    setError('');
    setFeedback('');
    setActingId(user._id);
    try {
      const response = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user._id, status: nextStatus }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        toast.error(data.message || 'Unable to update user status');
        return;
      }
      toast.success(data.message || `User ${action}d successfully.`);
      await loadUsers(page);
    } catch {
      toast.error('Unable to update user status.');
    } finally {
      setActingId('');
    }
  };

  const openEditDialog = (user) => {
    setEditingUser(user);
    setEditForm({
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email || '',
      phone: user.phone || user.notificationPhone || '',
    });
    setError('');
  };

  const updateUser = async (event) => {
    event.preventDefault();
    if (!editingUser) return;
    setActingId(editingUser._id);
    setError('');
    setFeedback('');
    try {
      const response = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: editingUser._id, ...editForm }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        reportMutationError(data.message || 'Unable to update user.');
        return;
      }
      reportMutationSuccess(data.message || 'User updated successfully.');
      setEditingUser(null);
      await loadUsers(page);
    } catch {
      reportMutationError('Unable to update user.');
    } finally {
      setActingId('');
    }
  };

  const openDeleteDialog = (targets) => {
    setDeleteTargets(targets);
    setDeleteCode('');
    setDeleteCodeSent(false);
    setError('');
  };

  const requestDeleteOtp = async () => {
    if (!deleteTargets.length || sendingDeleteOtp || confirmingDelete) return;
    setSendingDeleteOtp(true);
    setError('');
    try {
      const response = await fetch('/api/admin/users/delete-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userIds: deleteTargets.map((user) => String(user._id)),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        reportMutationError(data.message || 'Unable to send deletion OTP.');
        return;
      }
      setDeleteCodeSent(true);
      setDeleteCode('');
      reportMutationSuccess(data.message || 'Deletion OTP sent to your superadmin email.');
    } catch {
      reportMutationError('Unable to send deletion OTP.');
    } finally {
      setSendingDeleteOtp(false);
    }
  };

  const deleteUser = async (event) => {
    event.preventDefault();
    if (!deleteTargets.length || confirmingDelete || deleteCode.length !== 6) return;
    setConfirmingDelete(true);
    setError('');
    try {
      const response = await fetch('/api/admin/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userIds: deleteTargets.map((user) => String(user._id)),
          otp: deleteCode,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        reportMutationError(data.message || 'Unable to delete user.');
        return;
      }
      reportMutationSuccess(
        [data.message || 'User deleted successfully.', data.auditLogWarning]
          .filter(Boolean)
          .join(' '),
        Boolean(data.auditLogWarning)
      );
      setDeleteTargets([]);
      setSelectedUserIds([]);
      setDeleteCode('');
      setDeleteCodeSent(false);
      await loadUsers(page);
    } catch {
      reportMutationError('Unable to delete user.');
    } finally {
      setConfirmingDelete(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 rounded-3xl border border-border bg-linear-to-br from-card via-card/90 to-background p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            User Access
          </p>
          <h1 className="mt-2 text-3xl font-bold text-foreground">
            System users
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Admins can create and update accounts. Only superadmins can delete,
            after confirming with an email OTP.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm(initialForm);
            setCreateDialogOpen(true);
            setError('');
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
        >
          <Plus className="h-4 w-4" />
          Create user
        </button>
      </header>

      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {feedback ? (
        <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-success">
          {feedback}
        </p>
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-border bg-card/80">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" />
            <h2 className="text-xl font-semibold text-foreground">All users</h2>
            <span className="text-sm text-muted-foreground">({pagination.total})</span>
          </div>
          {currentUserRole === 'superadmin' ? (
            <button
              type="button"
              onClick={() =>
                openDeleteDialog(
                  users.filter((user) =>
                    selectedUserIds.includes(String(user._id))
                  )
                )
              }
              disabled={!selectedUserIds.length || confirmingDelete}
              className="inline-flex items-center gap-2 rounded-lg bg-destructive px-3 py-2 text-sm font-semibold text-destructive-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Delete selected ({selectedUserIds.length})
            </button>
          ) : null}
        </div>
        <div className="grid gap-3 border-b border-border p-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="relative block text-sm xl:col-span-2">
            <span className="sr-only">Search users</span>
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name, email, phone, member number, branch, location"
              className="w-full rounded-lg border border-input bg-background py-2 pl-9 pr-3"
            />
          </label>
          <label className="text-sm">
            <span className="sr-only">Filter by role</span>
            <select
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
            >
              <option value="all">All roles</option>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
              <option value="finance">Finance</option>
              <option value="superadmin">Superadmin</option>
              <option value="organizer">Organizer</option>
              <option value="election_superadmin">Election organizer</option>
              <option value="branch_admin">Branch admin</option>
              <option value="branch_observer">Branch observer</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              <span className="sr-only">Filter by status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="pending">Pending</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="sr-only">Filter by login history</span>
              <select
                value={loginFilter}
                onChange={(event) => setLoginFilter(event.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2"
              >
                <option value="all">Any login</option>
                <option value="has-login">Has logged in</option>
                <option value="never">Never logged in</option>
              </select>
            </label>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1160px] text-left text-sm">
            <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                {currentUserRole === 'superadmin' ? (
                  <th scope="col" className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label="Select all deletable users on this page"
                      checked={allUsersSelected}
                      disabled={!selectableUserIds.length}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setSelectedUserIds(selectableUserIds);
                        } else {
                          setSelectedUserIds([]);
                        }
                      }}
                      className="h-4 w-4 accent-primary"
                    />
                  </th>
                ) : null}
                <th scope="col" className="px-4 py-3">Name</th>
                <th scope="col" className="px-4 py-3">Email / Username</th>
                <th scope="col" className="px-4 py-3">Phone</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Election verification</th>
                <th scope="col" className="px-4 py-3">Joined</th>
                <th scope="col" className="px-4 py-3">Last login</th>
                <th scope="col" className="px-4 py-3">Login location</th>
                <th scope="col" className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((user) => {
                const userId = String(user._id);
                const role = String(user.role || 'member').toLowerCase();
                const isSelf = userId === currentUserId;
                const canManageTarget =
                  currentUserRole === 'superadmin' || role !== 'superadmin';
                const canChangeStatus = canManageTarget && !isSelf;
                const canDelete =
                  currentUserRole === 'superadmin' && !isSelf;

                return (
                  <tr key={userId} className="hover:bg-muted/20">
                    {currentUserRole === 'superadmin' ? (
                      <td className="px-4 py-3">
                        {canDelete ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${user.name || user.email || user.username || userId} for deletion`}
                            checked={selectedUserIds.includes(userId)}
                            onChange={(event) => {
                              setSelectedUserIds((current) =>
                                event.target.checked
                                  ? [...new Set([...current, userId])]
                                  : current.filter((id) => id !== userId)
                              );
                            }}
                            className="h-4 w-4 accent-primary"
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">
                        {user.name ||
                          `${user.firstName || ''} ${user.lastName || ''}`.trim() ||
                          user.username ||
                          'Unnamed user'}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{user.email || '—'}</p>
                      {user.username ? (
                        <p className="text-xs text-muted-foreground">{user.username}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {user.phone || user.notificationPhone || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold uppercase text-primary">
                        {role.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5">
                        <Shield
                          className={`h-4 w-4 ${String(user.status || '').toLowerCase() === 'suspended' ? 'text-muted-foreground' : 'text-success'}`}
                        />
                        {user.status || 'Active'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {role === 'election_superadmin' ? (
                        <ElectionOrganizerVerificationReview
                          user={user}
                          canReview={currentUserRole === 'superadmin'}
                          onReviewed={() => loadUsers(page)}
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {displayDate(user.registrationDate || user.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {displayDateTime(user.lastLoginAt)}
                    </td>
                    <td className="max-w-56 truncate px-4 py-3" title={user.lastLoginLocation || ''}>
                      {user.lastLoginLocation || 'Unavailable'}
                    </td>
                    <td className="px-4 py-3">
                      {canManageTarget || canChangeStatus || canDelete ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Manage ${user.email || user.username || userId}`}
                              disabled={actingId === userId}
                              className="rounded p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            {canManageTarget ? (
                              <DropdownMenuItem onClick={() => openEditDialog(user)}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Edit details
                              </DropdownMenuItem>
                            ) : null}
                            {canChangeStatus ? (
                              <DropdownMenuItem onClick={() => updateStatus(user)}>
                                {String(user.status || '').toLowerCase() === 'suspended' ? (
                                  <CheckCircle className="mr-2 h-4 w-4" />
                                ) : (
                                  <Ban className="mr-2 h-4 w-4" />
                                )}
                                {String(user.status || '').toLowerCase() === 'suspended'
                                  ? 'Activate user'
                                  : 'Suspend user'}
                              </DropdownMenuItem>
                            ) : null}
                            {canDelete ? (
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => openDeleteDialog([user])}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete with OTP
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <span className="text-xs text-muted-foreground">No actions</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!loading && users.length === 0 ? (
                <tr>
                  <td
                    colSpan={currentUserRole === 'superadmin' ? 11 : 10}
                    className="px-4 py-10 text-center text-muted-foreground"
                  >
                    No users match these search and filter options.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4">
          <p className="text-sm text-muted-foreground">
            {pagination.total
              ? `Showing ${(page - 1) * pagination.pageSize + 1}–${Math.min(
                  page * pagination.pageSize,
                  pagination.total
                )} of ${pagination.total}`
              : 'No users to display'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              Rows per page
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                className="rounded-lg border border-input bg-background px-2 py-1.5 text-foreground"
              >
                {[10, 15, 20, 50].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={loading || page <= 1}
                className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
              >
                Previous
              </button>
              <span className="text-sm text-muted-foreground">
                Page {page} of {pagination.totalPages}
              </span>
              <button
                type="button"
                onClick={() =>
                  setPage((current) =>
                    Math.min(pagination.totalPages, current + 1)
                  )
                }
                disabled={loading || page >= pagination.totalPages}
                className="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </section>

      {createDialogOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <section className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl">
            <div>
              <h2 id="create-user-title" className="text-xl font-semibold">Create user</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Create a staff account and assign its initial role.
              </p>
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={createUser}>
              <label className="text-sm">First name
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.firstName}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, firstName: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Last name
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.lastName}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, lastName: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Email
                <input
                  type="email"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.email}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, email: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Phone (optional)
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.phone}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, phone: event.target.value }))
                  }
                />
              </label>
              <label className="text-sm">Temporary password
                <input
                  type="password"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.password}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, password: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Role
                <select
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={form.role}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, role: event.target.value }))
                  }
                >
                  <option value="admin">Admin</option>
                  <option value="finance">Finance</option>
                  {currentUserRole === 'superadmin' ? (
                    <option value="superadmin">Superadmin</option>
                  ) : null}
                </select>
              </label>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setCreateDialogOpen(false)}
                  disabled={saving}
                  className="rounded-lg border border-border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {saving ? 'Creating…' : 'Create user'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {editingUser ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <section className="w-full max-w-xl space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl">
            <div>
              <h2 id="edit-user-title" className="text-xl font-semibold">Edit user details</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Current role: <span className="font-semibold">{editingUser.role || 'member'}</span>
              </p>
            </div>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            <form className="grid gap-3 sm:grid-cols-2" onSubmit={updateUser}>
              <label className="text-sm">First name
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={editForm.firstName}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, firstName: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Last name
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={editForm.lastName}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, lastName: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="text-sm">Email
                <input
                  type="email"
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={editForm.email}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, email: event.target.value }))
                  }
                  required={!['branch_admin', 'branch_observer'].includes(editingUser.role)}
                />
              </label>
              <label className="text-sm">Phone
                <input
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2"
                  value={editForm.phone}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, phone: event.target.value }))
                  }
                />
              </label>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  disabled={actingId === String(editingUser._id)}
                  className="rounded-lg border border-border px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actingId === String(editingUser._id)}
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {actingId === String(editingUser._id) ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {deleteTargets.length ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-users-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <section className="w-full max-w-lg space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl">
            <div>
              <h2 id="delete-users-title" className="text-xl font-semibold">
                Delete {deleteTargets.length === 1 ? 'this user?' : `${deleteTargets.length} users?`}
              </h2>
              <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-sm text-muted-foreground">
                {deleteTargets.map((user) => (
                  <li key={String(user._id)}>
                    {user.name || user.email || user.username} · {user.role || 'member'}
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-sm text-muted-foreground">
              One email OTP will authorize deletion of all selected accounts.
              It expires in 30 minutes and is required to permanently delete them.
            </p>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
            {deleteCodeSent ? (
              <>
              <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
                OTP sent. Check your superadmin email.
              </p>
              <label className="block text-sm">
                Six-digit email OTP
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={deleteCode}
                  onChange={(event) =>
                    setDeleteCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono"
                />
              </label>
              </>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTargets([]);
                  setDeleteCode('');
                  setDeleteCodeSent(false);
                }}
                disabled={sendingDeleteOtp || confirmingDelete}
                className="rounded-lg border border-border px-4 py-2 text-sm"
              >
                Cancel
              </button>
              {!deleteCodeSent ? (
                <button
                  type="button"
                  onClick={requestDeleteOtp}
                  disabled={sendingDeleteOtp}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium disabled:opacity-60"
                >
                  {sendingDeleteOtp ? 'Sending OTP…' : 'Send email OTP'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={requestDeleteOtp}
                    disabled={sendingDeleteOtp || confirmingDelete}
                    className="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-60"
                  >
                    {sendingDeleteOtp ? 'Sending…' : 'Resend OTP'}
                  </button>
                  <button
                    type="button"
                    onClick={deleteUser}
                    disabled={confirmingDelete || deleteCode.length !== 6}
                    className="rounded-lg bg-destructive px-4 py-2 text-sm font-semibold text-destructive-foreground disabled:opacity-60"
                  >
                    {confirmingDelete
                      ? 'Deleting…'
                      : `Verify and delete ${deleteTargets.length}`}
                  </button>
                </>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {loading ? <p className="text-sm text-muted-foreground">Loading users…</p> : null}
    </div>
  );
}
