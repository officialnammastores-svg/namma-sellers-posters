import { Plus, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/FormFields';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useToast } from '../../components/ui/Toast';
import { apiRequest } from '../../lib/api';
import type { SellerCategory } from '../../types/domain';

export function CategoriesTab() {
  const { pushToast } = useToast();
  const [categories, setCategories] = useState<SellerCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ categories: SellerCategory[] }>('/api/categories');
      setCategories(res.categories || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load categories.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: { name: newName.trim(), sort_order: categories.length + 1, is_active: true },
      });
      setNewName('');
      pushToast({ variant: 'success', title: 'Category added' });
      await loadCategories();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Add failed',
        description: err instanceof Error ? err.message : 'Unable to create category.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(cat: SellerCategory) {
    try {
      await apiRequest(`/api/categories/${cat.id}`, {
        method: 'PATCH',
        body: { is_active: !cat.is_active },
      });
      await loadCategories();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to toggle category.',
      });
    }
  }

  async function handleDelete(cat: SellerCategory) {
    try {
      await apiRequest(`/api/categories/${cat.id}`, { method: 'DELETE' });
      pushToast({ variant: 'success', title: 'Category deleted' });
      await loadCategories();
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Delete failed',
        description: err instanceof Error ? err.message : 'Unable to delete category.',
      });
    }
  }

  if (loading) return <LoadingState message="Loading seller categories…" />;
  if (error) return <ErrorState message={error} onRetry={() => void loadCategories()} />;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[#17211C]">Seller Categories</h2>
        <p className="text-xs text-[#5B6862]">
          Manage storefront categories used during seller onboarding and filtering.
        </p>
      </div>

      <form onSubmit={handleAdd} className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E0D5] bg-white p-4">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category name (e.g. Bakery & Dairy)"
          className="max-w-sm"
        />
        <Button type="submit" size="sm" loading={saving} disabled={!newName.trim()}>
          <Plus className="h-3.5 w-3.5" />
          Add Category
        </Button>
      </form>

      <div className="rounded-xl border border-[#E5E0D5] bg-white divide-y divide-[#F3F0E8]">
        {categories.map((cat) => (
          <div key={cat.id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
            <div>
              <p className="font-medium text-[#17211C]">{cat.name}</p>
              <p className="font-mono text-[11px] text-[#717F78]">{cat.slug}</p>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge
                label={cat.is_active ? 'Active' : 'Disabled'}
                tone={cat.is_active ? 'success' : 'neutral'}
              />
              <Button size="sm" variant="secondary" onClick={() => void toggleActive(cat)}>
                {cat.is_active ? 'Disable' : 'Enable'}
              </Button>
              <button
                type="button"
                onClick={() => void handleDelete(cat)}
                title="Delete category"
                className="rounded-md p-1.5 text-[#991B1B] hover:bg-[#FDF0F0]"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
