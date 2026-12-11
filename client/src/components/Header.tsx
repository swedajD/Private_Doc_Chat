import { AuthUser } from '../api';
import { ShieldCheckIcon } from './Icons';

export type MobilePanel = 'chats' | 'chat' | 'docs';

interface HeaderProps {
  user: AuthUser;
  chatsCount: number;
  documentsCount: number;
  mobilePanel: MobilePanel;
  onSelectMobilePanel: (panel: MobilePanel) => void;
  onLogout: () => void;
}

export function Header({
  user,
  chatsCount,
  documentsCount,
  mobilePanel,
  onSelectMobilePanel,
  onLogout,
}: HeaderProps) {
  const userInitial = user.email.charAt(0).toUpperCase();

  return (
    <>
      <header className="h-14 shrink-0 border-b border-slate-200/90 bg-white/95 backdrop-blur px-4 md:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheckIcon className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-semibold tracking-tight text-slate-900 truncate">
              Private Document Chat
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200/90 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Verified Citations Only
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 pl-1.5 pr-3 py-1">
            <span className="w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] font-semibold flex items-center justify-center">
              {userInitial}
            </span>
            <span className="hidden sm:inline text-xs font-medium text-slate-700 max-w-[180px] truncate">
              {user.email}
            </span>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:border-slate-300 transition cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="md:hidden grid grid-cols-3 border-b border-slate-200 bg-white text-xs font-medium">
        <button
          type="button"
          onClick={() => onSelectMobilePanel('chats')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'chats'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Chats ({chatsCount})
        </button>
        <button
          type="button"
          onClick={() => onSelectMobilePanel('chat')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'chat'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Chat
        </button>
        <button
          type="button"
          onClick={() => onSelectMobilePanel('docs')}
          className={`py-2.5 border-b-2 transition ${
            mobilePanel === 'docs'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500'
          }`}
        >
          Docs ({documentsCount})
        </button>
      </div>
    </>
  );
}
