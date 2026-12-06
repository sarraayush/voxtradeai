'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  FileText,
  LayoutDashboard,
  PhoneCall,
  Radio,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { useVoxTradeStore } from '@/lib/store';
import { cn, formatINR } from '@/lib/utils';

const NAV_LINKS = [
  { href: '/', label: 'Overview', icon: Radio },
  { href: '/dashboard', label: 'Watchlist & Rules', icon: LayoutDashboard },
  { href: '/simulator', label: 'Shock Simulator', icon: Zap },
  { href: '/call-experience', label: 'Live Call', icon: PhoneCall },
  { href: '/audit-log', label: 'Audit Log', icon: FileText },
];

interface VoiceStatusResponse {
  geminiConfigured: boolean;
  upstoxSandboxConfigured: boolean;
  connectionMode: 'gemini_live' | 'simulated_fallback';
}

export function Navbar() {
  const pathname = usePathname();
  const securityConfig = useVoxTradeStore((s) => s.securityConfig);
  const activeCallLog = useVoxTradeStore((s) => s.activeCallLog);

  const { data: voiceStatus } = useQuery<VoiceStatusResponse>({
    queryKey: ['voice-status'],
    queryFn: async () => {
      const res = await fetch('/api/voice');
      if (!res.ok) throw new Error('Failed to fetch voice status');
      return res.json();
    },
    staleTime: 60_000,
  });

  const remainingCap = Math.max(
    0,
    securityConfig.dailyExposureCap - securityConfig.usedDailyExposure
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#06090f]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-sky-500 text-slate-950 shadow-lg shadow-emerald-500/20">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold tracking-tight text-white">
                VoxTrade AI
              </span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                NSE
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Voice Trading Co-Pilot
            </p>
          </div>
        </Link>

        {/* Navigation links */}
        <nav className="flex items-center gap-1 overflow-x-auto">
          {NAV_LINKS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap',
                  active
                    ? 'bg-slate-800/90 text-white border border-slate-700/80'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {item.href === '/call-experience' && activeCallLog && (
                  <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
                )}
              </Link>
            );
          })}
        </nav>

        {/* Status pills */}
        <div className="hidden items-center gap-2 lg:flex">
          <Badge
            variant={voiceStatus?.geminiConfigured ? 'emerald' : 'amber'}
            title="Gemini Live WebSocket Status"
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                voiceStatus?.geminiConfigured ? 'bg-emerald-400' : 'bg-amber-400'
              )}
            />
            {voiceStatus?.geminiConfigured
              ? 'Gemini Live Ready'
              : 'Simulated Voice Mode'}
          </Badge>

          <Badge variant="cyan">
            {securityConfig.brokerId === 'upstox'
              ? voiceStatus?.upstoxSandboxConfigured
                ? 'Upstox Sandbox API'
                : 'Upstox Sandbox Sim'
              : 'DhanHQ Sandbox Sim'}
          </Badge>

          <div className="flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/90 px-3 py-1 text-xs">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span className="text-slate-400">Cap Left:</span>
            <span className="font-mono font-semibold tabular-nums text-emerald-300">
              {formatINR(remainingCap, 0)}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
