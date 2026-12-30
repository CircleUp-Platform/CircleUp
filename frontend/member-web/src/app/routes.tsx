import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { LoginPage } from '../features/auth/pages/LoginPage';
import {
  ADMIN_PORTAL_URL,
  MEMBER_HOME_PATH,
  isAdminRole,
  redirectToAdminPortal,
} from '../features/auth/utils/roleRouting';
import { StatusNotice } from '../shared/components/StatusNotice';
import { ProtectedRoute } from './guards/ProtectedRoute';
import { AppLayout } from './layout/AppLayout';
import { NotFoundPage } from './pages/NotFoundPage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { useAuth } from './providers/authContext';

// Route-level code splitting: heavy feature libraries (Leaflet, LiveKit, Media, etc.)
// are loaded on demand only when a user visits the corresponding route.
const RegisterPage = lazy(() =>
  import('../features/auth/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const VerifyEmailPage = lazy(() =>
  import('../features/auth/pages/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const GuardianConsentConfirmPage = lazy(() =>
  import('../features/auth/pages/GuardianConsentConfirmPage').then((m) => ({
    default: m.GuardianConsentConfirmPage,
  })),
);
const ProtectedWorkspacePlaceholderPage = lazy(() =>
  import('./pages/ProtectedWorkspacePlaceholderPage').then((m) => ({
    default: m.ProtectedWorkspacePlaceholderPage,
  })),
);
const FriendsPage = lazy(() =>
  import('../features/friends/pages/FriendsPage').then((m) => ({ default: m.FriendsPage })),
);
const HomePage = lazy(() =>
  import('../features/home/HomePage').then((m) => ({ default: m.HomePage })),
);
const CirclesPage = lazy(() =>
  import('../features/circles/CirclesPage').then((m) => ({ default: m.CirclesPage })),
);
const CircleDetailPage = lazy(() =>
  import('../features/circles/CircleDetailPage').then((m) => ({ default: m.CircleDetailPage })),
);
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const ExpensesPage = lazy(() =>
  import('../features/expenses').then((m) => ({ default: m.ExpensesPage })),
);
const EventsPage = lazy(() =>
  import('../features/events').then((m) => ({ default: m.EventsPage })),
);
const InvitationsPage = lazy(() =>
  import('../features/invitations/InvitationsPage').then((m) => ({ default: m.InvitationsPage })),
);
const ProfilePage = lazy(() =>
  import('../features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const MediaAlbumsPage = lazy(() =>
  import('../features/media/pages/MediaAlbumsPage').then((m) => ({ default: m.MediaAlbumsPage })),
);
const AlbumDetailPage = lazy(() =>
  import('../features/media/pages/AlbumDetailPage').then((m) => ({ default: m.AlbumDetailPage })),
);
const ChatPage = lazy(() =>
  import('../features/chat/pages/ChatPage').then((m) => ({ default: m.ChatPage })),
);
const LocationPage = lazy(() =>
  import('../features/location/pages/LocationPage').then((m) => ({ default: m.LocationPage })),
);
const NotificationsPage = lazy(() =>
  import('../features/notifications/pages/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const ReportsPage = lazy(() =>
  import('../features/reports/pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);

function RouteLoadingFallback() {
  return (
    <main className="cu-auth-page" aria-busy="true">
      <StatusNotice
        title="Loading page"
        message="Preparing the requested view..."
      />
    </main>
  );
}

function RootEntryRedirect() {
  const { status, isAuthenticated, user } = useAuth();

  if (status === 'loading') {
    return (
      <main className="cu-auth-page">
        <StatusNotice
          title="Checking session"
          message="Verifying authentication state..."
        />
      </main>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (isAdminRole(user?.roles)) {
    redirectToAdminPortal(ADMIN_PORTAL_URL);
    return (
      <main className="cu-auth-page">
        <StatusNotice
          title="Redirecting to Admin Portal"
          message="Administrator accounts use the CircleUp Admin Portal."
        />
      </main>
    );
  }

  return <Navigate to={MEMBER_HOME_PATH} replace />;
}

interface InvitationsRouteState {
  invitationIds?: unknown;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function InvitationsRoute() {
  const { user } = useAuth();
  const { state } = useLocation();
  const [searchParams] = useSearchParams();

  if (!user?.id) {
    return (
      <StatusNotice
        tone="warning"
        title="Authentication required"
        message="Unable to load invitations without an authenticated user identifier."
      />
    );
  }

  const stateIds = (state as InvitationsRouteState | null)?.invitationIds;
  const fromState = Array.isArray(stateIds)
    ? stateIds.filter((id): id is string => isNonEmptyString(id))
    : [];
  const fromQuery = searchParams
    .getAll('invitationId')
    .concat(
      (searchParams.get('invitationIds') ?? '')
        .split(',')
        .map((id) => id.trim()),
    )
    .filter(isNonEmptyString);

  const invitationIds = Array.from(new Set([...fromState, ...fromQuery]));

  return <InvitationsPage invitationIds={invitationIds} actingUserId={user.id} />;
}

function ProfileRoute() {
  const { user } = useAuth();
  if (!user?.id) {
    return (
      <StatusNotice
        tone="warning"
        title="Authentication required"
        message="Unable to load profile without an authenticated user identifier."
      />
    );
  }
  return <ProfilePage userId={user.id} fallbackEmail={user.email} />;
}

/**
 * Central route registry for Member Web.
 * Unauthenticated visitors always land on the unified Login / Sign Up entry page.
 */
export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        <Route path="/" element={<RootEntryRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/guardian-consent/confirm" element={<GuardianConsentConfirmPage />} />

        <Route element={<AppLayout />}>
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/home" element={<HomePage />} />
            <Route path="/dashboard" element={<Navigate to="/home" replace />} />
            <Route path="/workspace" element={<ProtectedWorkspacePlaceholderPage />} />
            <Route path="/circles" element={<CirclesPage />} />
            <Route path="/circles/:groupId" element={<CircleDetailPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/friends" element={<FriendsPage />} />
            <Route path="/groups" element={<Navigate to="/circles" replace />} />
            <Route path="/groups/:groupId/expenses" element={<ExpensesPage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/groups/:groupId/events" element={<EventsPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/invitations" element={<InvitationsRoute />} />
            <Route path="/profile" element={<ProfileRoute />} />
            <Route path="/media" element={<MediaAlbumsPage />} />
            <Route path="/media/albums/:albumId" element={<AlbumDetailPage />} />
            <Route path="/calls" element={<Navigate to="/chat?tab=calls" replace />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/location" element={<LocationPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
