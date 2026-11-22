import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { Subject, firstValueFrom, of, timeout } from 'rxjs';
import { catchError, takeUntil } from 'rxjs/operators';

export type AppLang = 'en' | 'ar';

const STORAGE_KEY = 'lang';

@Injectable({ providedIn: 'root' })
export class LocaleService {
  private readonly translate = inject(TranslateService);
  private readonly appRef = inject(ApplicationRef);
  private readonly langSignal = signal<AppLang>('en');

  readonly lang = this.langSignal.asReadonly();

  async init(): Promise<void> {
    this.translate.addLangs(['en', 'ar']);
    const initial = this.resolveInitial();
    await this.use(initial, false);
  }

  async use(lang: AppLang, persist = true): Promise<void> {
    // Apply dir/lang immediately so shell RTL class stays in sync with onLangChange.
    this.langSignal.set(lang);
    this.applyDocument(lang);

    try {
      await firstValueFrom(
        this.translate.use(lang).pipe(
          timeout({ first: 8000 }),
          catchError(() => of(undefined)),
        ),
      );
    } catch {
      lang = 'en';
      this.langSignal.set(lang);
      this.applyDocument(lang);
      await firstValueFrom(
        this.translate.use('en').pipe(
          timeout({ first: 800 }),
          catchError(() => of(undefined)),
        ),
      );
    }
    this.appRef.tick();
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        /* ignore */
      }
    }
  }

  toggle(): Promise<void> {
    return this.use(this.langSignal() === 'ar' ? 'en' : 'ar');
  }

  isRtl(lang: AppLang = this.langSignal()): boolean {
    return lang === 'ar';
  }

  /** Sync component RTL state whenever the user toggles language (shell, settings, login). */
  observeLang(destroy$: Subject<void>, onChange: (lang: AppLang, rtl: boolean) => void): void {
    const emit = () => onChange(this.langSignal(), this.isRtl());
    emit();
    this.translate.onLangChange.pipe(takeUntil(destroy$)).subscribe((event) => {
      const lang: AppLang = event.lang === 'ar' ? 'ar' : 'en';
      onChange(lang, lang === 'ar');
    });
  }

  private resolveInitial(): AppLang {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'ar' || saved === 'en') return saved;
    } catch {
      /* ignore */
    }
    const nav = (navigator.language || 'en').toLowerCase();
    return nav.startsWith('ar') ? 'ar' : 'en';
  }

  private applyDocument(lang: AppLang): void {
    const dir = lang === 'ar' ? 'rtl' : 'ltr';
    const html = document.documentElement;
    html.lang = lang;
    html.dir = dir;
    html.setAttribute('dir', dir);
    if (document.body) {
      document.body.dir = dir;
      document.body.setAttribute('dir', dir);
    }
  }
}
