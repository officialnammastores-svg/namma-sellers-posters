import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { BrandTab } from './settings/BrandTab';
import { CategoriesTab } from './settings/CategoriesTab';
import { MasterPostersTab } from './settings/MasterPostersTab';
import { MessagingTab } from './settings/MessagingTab';
import { PlatformTab } from './settings/PlatformTab';
import { TeamTab } from './settings/TeamTab';

type SettingsTabKey = 'team' | 'masters' | 'categories' | 'brand' | 'messaging' | 'platform';

export function SettingsPage() {
  const { isOwner, can } = useAuth();
  const [searchParams] = useSearchParams();

  const allTabs: Array<{ key: SettingsTabKey; label: string; visible: boolean }> = [
    { key: 'team', label: 'Team', visible: isOwner || can('perm_manage_team') },
    { key: 'masters', label: 'Master Posters', visible: isOwner || can('perm_manage_settings') },
    { key: 'categories', label: 'Categories', visible: isOwner || can('perm_manage_settings') },
    { key: 'brand', label: 'Brand', visible: isOwner || can('perm_manage_settings') },
    { key: 'messaging', label: 'Messaging', visible: isOwner || can('perm_manage_settings') },
    { key: 'platform', label: 'Platform', visible: isOwner || can('perm_manage_settings') },
  ];
  const tabs = allTabs.filter((t) => t.visible);

  const requestedTab = searchParams.get('tab') as SettingsTabKey | null;
  const initialTab =
    (requestedTab && tabs.some((t) => t.key === requestedTab) ? requestedTab : tabs[0]?.key) ||
    'platform';

  const [activeTab, setActiveTab] = useState<SettingsTabKey>(initialTab);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[#17211C]">Settings</h1>
        <p className="mt-0.5 text-xs text-[#5B6862]">
          Manage workspace access, master poster designs, categories, brand logos, messaging, and
          platform configuration.
        </p>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#E5E0D5] pb-px">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`border-b-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeTab === tab.key
                ? 'border-[#143D2B] text-[#143D2B]'
                : 'border-transparent text-[#5B6862] hover:text-[#17211C]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div>
        {activeTab === 'team' && <TeamTab />}
        {activeTab === 'masters' && <MasterPostersTab />}
        {activeTab === 'categories' && <CategoriesTab />}
        {activeTab === 'brand' && <BrandTab />}
        {activeTab === 'messaging' && <MessagingTab />}
        {activeTab === 'platform' && <PlatformTab />}
      </div>
    </div>
  );
}
