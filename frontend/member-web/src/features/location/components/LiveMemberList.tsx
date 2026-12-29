import {
  formatMemberDisplayName,
  useMemberProfiles,
} from '../../groups/utils/memberProfiles';
import { EmptyState } from '../../../shared/components/EmptyState';
import { MapPinIcon } from '../../../shared/components/Icons';
import { StatusNotice } from '../../../shared/components/StatusNotice';
import type { LiveMemberLocationResponse } from '../types/location';
import { getMemberMarkerColor } from './LiveLocationMap';
import { LiveMemberCard } from './LiveMemberCard';

interface LiveMemberListProps {
  members: LiveMemberLocationResponse[];
  currentUserId: string | null;
  isLoading: boolean;
  selectedUserId?: string | null;
  onSelectMember?: (userId: string) => void;
}

export function LiveMemberList({
  members,
  currentUserId,
  isLoading,
  selectedUserId = null,
  onSelectMember,
}: LiveMemberListProps) {
  const userIds = members.map((member) => member.userId);
  const { profiles } = useMemberProfiles(userIds);

  if (isLoading) {
    return (
      <StatusNotice
        title="Loading live locations"
        message="Checking active sharing sessions for this group..."
      />
    );
  }

  if (members.length === 0) {
    return (
      <EmptyState
        icon={<MapPinIcon />}
        title="No active location shares"
        description="When group members start sharing their location, their live status will appear here."
      />
    );
  }

  return (
    <section
      aria-label="Active group member locations"
      style={{
        display: 'grid',
        gap: '0.75rem',
        gridTemplateColumns: 'repeat(auto-fill, minmax(18rem, 1fr))',
      }}
    >
      {members.map((member) => {
        const isCurrentUser = currentUserId !== null && member.userId === currentUserId;
        const isSelected = selectedUserId !== null && member.userId === selectedUserId;
        const profile = profiles[member.userId];
        return (
          <LiveMemberCard
            key={member.userId}
            member={member}
            displayName={formatMemberDisplayName(member.userId, profiles)}
            isCurrentUser={isCurrentUser}
            isSelected={isSelected}
            accentColor={getMemberMarkerColor(member.userId, isCurrentUser)}
            avatarUrl={profile?.profileImage ?? null}
            onSelect={onSelectMember ? () => onSelectMember(member.userId) : undefined}
          />
        );
      })}
    </section>
  );
}
