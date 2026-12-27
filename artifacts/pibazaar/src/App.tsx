import { lazy, Suspense } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import StoreHydration from "@/components/providers/StoreHydration";
import ThemeProvider from "@/components/providers/ThemeProvider";
import PiAuthProvider from "@/components/providers/PiAuthProvider";
import { FeatureFlagsProvider } from "@/hooks/useFeatureFlags";
import Navbar from "@/components/Navbar";
import RootErrorBoundary from "@/components/RootErrorBoundary";
import GlobalModal from "@/components/GlobalModal";
import BottomNav from "@/components/BottomNav";
import ErrorBoundary from "@/components/ErrorBoundary";
import RouteTitle from "@/components/RouteTitle";
import SkipToContent, { MainLandmarkSync } from "@/components/SkipToContent";

// Pages
import HomePage from "@/app/page";
import BrowsePage from "@/app/browse/page";
import BulkUploadPage from "@/app/bulk-upload/page";
import ChatListPage from "@/app/chat/page";
import ChatRoomPage from "@/app/chat/[id]/page";
import ChatNewPage from "@/app/chat/new/page";
import CheckoutPage from "@/app/checkout/[listingId]/page";
import CreatePage from "@/app/create/page";
import DashboardPage from "@/app/dashboard/page";
import LoginPage from "@/app/login/page";
import MapPage from "@/app/map/page";
import MarketplacePage from "@/app/marketplace/page";
import MessagesPage from "@/app/messages/page";
import ChatRoomPageV2 from "@/app/messages/[chatId]/page";
import NotificationsPage from "@/app/notifications/page";
import OrdersPage from "@/app/orders/page";
import OrderDetailPage from "@/app/orders/[orderId]/page";
import PrivacyPage from "@/app/privacy/page";
import ProductDetailPage from "@/app/products/[id]/page";
import ProfilePage from "@/app/profile/page";
import SellerShopPage from '@/app/shop/[sellerId]/page'
import TermsPage from "@/app/terms/page";
import SettingsPage from "@/app/settings/page";
import ShippingPage from "@/app/shipping/page";
import EscrowPage from "@/app/transactions/escrow/[transactionId]/page";
import NotFound from "@/app/not-found";
import SavedPage from "@/app/saved/page";
import SupportPage from "@/app/support/page";
import RefundPage from "@/app/refund/page";
import SavedSearchesPage from "@/app/saved-searches/page";
import DiscoveryPage from "@/app/discovery/page";
import SellerAnalyticsPage from "@/app/seller/analytics/page";
import DisputesPage from "@/app/disputes/page";
// Admin UI is code-split so it stays out of the public consumer bundle.
const AdminFeaturesPage = lazy(() => import("@/app/admin/features/page"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Client errors (404 not found, 401/403 unauthorized, ...) will not succeed
      // on retry, so fail fast instead of leaving pages on skeletons for seconds.
      // Server (5xx) and network errors keep React Query's default retry behavior.
      retry: (failureCount, error) => {
        const status = (error as { status?: unknown } | null)?.status;
        if (typeof status === "number" && status >= 400 && status < 500) return false;
        return failureCount < 3;
      },
    },
  },
});

function AppRoutes() {
  return (
    <ErrorBoundary>
      <Switch>
        <Route path="/" component={HomePage} />
        <Route path="/browse" component={BrowsePage} />
        <Route path="/bulk-upload" component={BulkUploadPage} />
        <Route path="/chat" component={ChatListPage} />
        <Route path="/chat/new" component={ChatNewPage} />
        <Route path="/chat/:id" component={ChatRoomPage} />
        <Route path="/checkout/:listingId" component={CheckoutPage} />
        <Route path="/create" component={CreatePage} />
        <Route path="/dashboard" component={DashboardPage} />
        <Route path="/login" component={LoginPage} />
        <Route path="/map" component={MapPage} />
        <Route path="/marketplace" component={MarketplacePage} />
        <Route path="/messages" component={MessagesPage} />
        <Route path="/messages/:chatId" component={ChatRoomPageV2} />
        <Route path="/notifications" component={NotificationsPage} />
        <Route path="/orders" component={OrdersPage} />
        <Route path="/orders/:orderId" component={OrderDetailPage} />
        <Route path="/products/:id" component={ProductDetailPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/profile" component={ProfilePage} />
        <Route path="/shop/:sellerId" component={SellerShopPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/support" component={SupportPage} />
        <Route path="/help" component={SupportPage} />
        <Route path="/refund" component={RefundPage} />
        <Route path="/refunds" component={RefundPage} />
        <Route path="/shipping" component={ShippingPage} />
        <Route path="/transactions/escrow/:transactionId" component={EscrowPage} />
        <Route path="/saved" component={SavedPage} />
        <Route path="/saved-searches" component={SavedSearchesPage} />
        <Route path="/discovery" component={DiscoveryPage} />
        <Route path="/analytics" component={SellerAnalyticsPage} />
        <Route path="/seller/analytics" component={SellerAnalyticsPage} />
        <Route path="/disputes" component={DisputesPage} />
        <Route path="/admin/features">
          <Suspense
            fallback={
              <main className="min-h-screen bg-[#FBF7F1] px-4 pt-6" aria-busy="true" aria-label="Loading feature flags">
                <div className="phone-shell space-y-3">
                  <div className="skeleton-shimmer h-8 w-48 rounded-lg" />
                  <div className="skeleton-shimmer h-24 w-full rounded-2xl" />
                  <div className="skeleton-shimmer h-24 w-full rounded-2xl" />
                </div>
              </main>
            }
          >
            <AdminFeaturesPage />
          </Suspense>
        </Route>
        <Route component={NotFound} />
      </Switch>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
        <StoreHydration />
        <ThemeProvider>
          <FeatureFlagsProvider>
          <PiAuthProvider>
            <SkipToContent />
            <RouteTitle />
            <MainLandmarkSync />
            <Navbar />
            <RootErrorBoundary>
              <div data-app-content="">
                <AppRoutes />
              </div>
            </RootErrorBoundary>
            <GlobalModal />
            <BottomNav />
          </PiAuthProvider>
          </FeatureFlagsProvider>
        </ThemeProvider>
      </WouterRouter>
    </QueryClientProvider>
  );
}

export default App;
