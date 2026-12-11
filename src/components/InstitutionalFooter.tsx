import React, { useState } from 'react';
import { X } from 'lucide-react';

interface InstitutionalFooterProps {
  version?: string;
  onNavigate?: (path: string) => void;
}

type InfoModalType = 'support' | 'accessibility' | 'privacy' | 'kvkk' | null;

const MODAL_CONTENT: Record<Exclude<InfoModalType, null>, { title: string; body: string[] }> = {
  support: {
    title: 'Yardım ve Teknik Destek',
    body: [
      'ÇMP Core kurumsal çalışma alanı, Çağdaş Müzik Platformu üyeleri ve koordinatörlükleri için davetli erişimle çalışır.',
      'Hesap aktivasyonu, birim yetkisi değişikliği, teknik arıza veya parola sıfırlama talepleri için Genel Sekreterlik ile ÇMP Connect veya kurumsal e-posta kanalları üzerinden iletişime geçebilirsiniz.',
    ],
  },
  accessibility: {
    title: 'Erişilebilirlik Taahhüdü',
    body: [
      'ÇMP Core arayüzü klavye ile tam gezinme, yüksek kontrastlı tipografi, ekran okuyucu dostu semantik başlıklar ve Braille nota hazırlık takibi destekleri ile geliştirilmektedir.',
      'Erişilebilirlik geri bildirimlerinizi Bilgi Bankası veya Destek kanalından iletebilirsiniz.',
    ],
  },
  privacy: {
    title: 'Kurumsal Gizlilik İlkeleri',
    body: [
      'Sistemdeki tüm görevler, doğrudan mesajlar, partisyon dosyaları, başvuru kayıtları ve belgeler rol ve birim bazlı sunucu yetkilendirmesiyle korunur.',
      'Kullanıcı parolaları tuzlanmış scrypt özetiyle saklanır; oturumlar HttpOnly güvenli çerezlerle yönetilir.',
    ],
  },
  kvkk: {
    title: 'KVKK Aydınlatma Metni',
    body: [
      '6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında üye iletişim, gönüllülük ve katılım verileri yalnızca Çağdaş Müzik Platformu kurumsal faaliyetleri amacıyla işlenir.',
      'İletişim bilgilerinizin diğer üyelere görünürlüğünü Üye Dizini & Profil ekranından dilediğiniz zaman gizleyebilirsiniz.',
    ],
  },
};

export function InstitutionalFooter({ version = '2.7.0', onNavigate }: InstitutionalFooterProps) {
  const [activeModal, setActiveModal] = useState<InfoModalType>(null);
  const year = new Date().getFullYear();

  return (
    <>
      <footer className="mt-4 border-t border-slate-200/80 dark:border-slate-800/80 pt-3 pb-4 px-4 sm:px-6 text-[11.5px] text-slate-500 dark:text-slate-400">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-1">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              © {year} Çağdaş Müzik Platformu (ÇMP)
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              ÇMP Core v{version}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('/knowledge')}
                className="hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors cursor-pointer"
              >
                Bilgi Bankası
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveModal('support')}
              className="hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              Destek
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('accessibility')}
              className="hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              Erişilebilirlik
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('privacy')}
              className="hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              Gizlilik
            </button>
            <button
              type="button"
              onClick={() => setActiveModal('kvkk')}
              className="hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              KVKK
            </button>
          </div>
        </div>
      </footer>

      {activeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 shadow-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {MODAL_CONTENT[activeModal].title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                aria-label="Kapat"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {MODAL_CONTENT[activeModal].body.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
