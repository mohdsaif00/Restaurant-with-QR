import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, Printer, X } from 'lucide-react';

interface QrPreviewModalProps {
  title: string;
  subtitle: string;
  url: string;
  fileName?: string;
  onClose: () => void;
  onOpen?: () => void;
}

export function QrPreviewModal({
  title,
  subtitle,
  url,
  fileName = 'table-qr.png',
  onClose,
  onOpen,
}: QrPreviewModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(url, {
      width: 360,
      margin: 2,
      color: { dark: '#18181b', light: '#ffffff' },
    })
      .then((res) => {
        if (active) setDataUrl(res);
      })
      .catch(() => {
        if (active) setError('Could not generate QR code image.');
      });
    return () => {
      active = false;
    };
  }, [url]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 text-center shadow-xl">
        <div className="flex items-center justify-between no-print">
          <h3 className="font-display text-base font-bold text-zinc-900 dark:text-zinc-100">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR code modal"
            className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 p-4 rounded-xl bg-white border border-zinc-200 inline-block">
          {error ? (
            <div className="w-56 h-56 flex items-center justify-center text-xs text-red-600">
              {error}
            </div>
          ) : dataUrl ? (
            <img src={dataUrl} alt={`QR code for ${title}`} className="w-56 h-56 mx-auto" />
          ) : (
            <div className="w-56 h-56 rounded-lg bg-zinc-100 animate-pulse" />
          )}
          <p className="mt-2 font-display text-sm font-bold text-zinc-900">{title}</p>
          <p className="text-xs text-zinc-600">{subtitle}</p>
        </div>

        <p className="mt-3 font-mono text-[11px] text-zinc-500 break-all no-print">
          {url}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 no-print">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="h-10 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!dataUrl}
            className="h-10 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          {onOpen && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpen();
              }}
              className="h-10 rounded-lg bg-orange-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-orange-700"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open menu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
