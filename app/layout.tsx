import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import ServiceWorkerRegistration from "@/components/ServiceWorkerRegistration";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import LandscapeBlocker from "@/components/LandscapeBlocker";
import { AuthProvider } from "@/contexts/AuthProvider";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import ErrorReporter from "@/components/ErrorReporter";
import UpdateRequiredBanner from "@/components/UpdateRequiredBanner";
import startupScreens from "@/lib/startupScreens.json";

export const metadata: Metadata = {
  title: "PlanR",
  description: "Goal-oriented planning with integrated progress tracking",
  manifest: "/manifest.json",
  icons: {
    // app/favicon.ico is linked by Next itself; the SVG serves browsers that
    // prefer it.
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "PlanR",
    // What an installed iOS PWA shows before the page paints: the splash's
    // first frame, per screen and theme (scripts/generate-brand-assets.mjs).
    startupImage: startupScreens.flatMap(({ w, h, dpr }) =>
      (["light", "dark"] as const).map((theme) => ({
        url: `/splash/startup-${w * dpr}x${h * dpr}-${theme}.png`,
        media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait) and (prefers-color-scheme: ${theme})`,
      }))
    ),
  },
  // iOS otherwise turns every "6:15 AM" on the timeline into a dotted-underlined
  // calendar link (and numbers into phone links). None of it is useful here.
  formatDetection: {
    telephone: false,
    date: false,
    address: false,
    email: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F0F3F2" },
    { media: "(prefers-color-scheme: dark)", color: "#060807" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // `interactive-widget` is an Android-Chrome-only viewport key; iOS Safari logs
  // "not recognized and ignored". Omitted since this is an iOS-first PWA.
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`h-full antialiased ${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      {/* Inline theme script runs synchronously before first paint — eliminates dark-mode flash */}
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{
var apply=function(dark){document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light';};
var t=localStorage.getItem('theme');
apply(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches));
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',function(e){if(!localStorage.getItem('theme'))apply(e.matches);});
try{
  var nav=navigator;
  var ua=nav.userAgent||'';
  // iOS Safari/PWA can't expose deviceMemory and reports >2 cores, so the
  // generic low-end checks never fire there. iOS handles backdrop-filter over
  // scrolling content poorly, so treat all iPhones/iPads as "reduce blur".
  var isIOS=/iPad|iPhone|iPod/.test(ua)||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
  var lowEnd=isIOS||(nav.hardwareConcurrency!=null&&nav.hardwareConcurrency<=2)||(nav.deviceMemory!=null&&nav.deviceMemory<=2)||((nav.connection||{}).saveData===true)||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(lowEnd)document.documentElement.classList.add('reduce-blur');
}catch(e2){}
}catch(e){}})();`,
          }}
        />
      </head>
      {/* Body owns the top safe-area inset once (so the desktop/iPad layout,
          which has no fixed mobile header, still clears the status bar). The
          fixed mobile header adds the inset to its own height, and the mobile
          scroll content offsets by just the header's base height (64px) — the
          body padding supplies the inset, so it is NOT added again there. */}
      {/* No paddingTop:safe-area here — every shell/header/sheet (IOSHeader,
          ScheduleApp headers, BottomSheet, TaskSheet) already applies
          env(safe-area-inset-top) itself. Padding it on <body> too double-counted
          the inset on notched iPhones: a ~2× top gap plus the body's own
          bg-neutral-50 showing as a band under the white header. Left/right stay
          (nothing else handles the landscape notch). */}
      <body className="min-h-full flex flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-white font-sans" style={{ paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
        {/* First-paint splash: static HTML so it shows before any JS runs, in
            the theme the head script already set. lib/splash.ts removes it once
            the schedule is ready. Inner HTML so React never owns (or later
            trips over) the node it removes. Styles: app/globals.css. */}
        <div
          className="contents"
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html:
              '<div id="planr-splash" aria-hidden="true"><div class="planr-splash-mark"><span class="planr-splash-bar"></span><span class="planr-splash-bar"></span><span class="planr-splash-dot"></span></div></div>',
          }}
        />
        <LandscapeBlocker />
        <ErrorReporter />
        <ServiceWorkerRegistration />
        <PWAInstallPrompt />
        <UpdateRequiredBanner />
        <AuthProvider>
          <ErrorBoundary>
            {children}
          </ErrorBoundary>
        </AuthProvider>
      </body>
    </html>
  );
}
