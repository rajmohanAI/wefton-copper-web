'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Barcode } from 'lucide-react';
import { fetchSerialCatalog, type SerialCatalog } from '@/services/serialgenService';
import CustomRangeForm from './CustomRangeForm';
import SerialHistory from './SerialHistory';
import StickerBatch from './StickerBatch';
import StickerExcelUpload from './StickerExcelUpload';

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-medium tracking-wider uppercase text-[var(--text-muted)] mb-3">{children}</h2>;
}

export default function SerialGenClient() {
  const [catalog, setCatalog] = useState<SerialCatalog | null>(null);
  const [error, setError] = useState('');
  const [printCount, setPrintCount] = useState(0);

  // Reloaded after every print so "next serial" reflects what was just used.
  const refresh = useCallback(() => {
    fetchSerialCatalog()
      .then(setCatalog)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load products.'));
  }, []);

  useEffect(refresh, [refresh]);

  const onPrinted = useCallback(() => {
    refresh();
    setPrintCount((n) => n + 1);
  }, [refresh]);

  return (
    <div className="min-h-screen pt-[var(--page-offset)] bg-[var(--bg-dark)] p-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <div>
          <h1 className="text-3xl font-light text-[var(--copper-light)] mb-2 flex items-center gap-2">
            <Barcode size={28} /> Serial / Barcode Generator
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Product stickers are 2 × 1.5 inch, three copies of each serial per row on A4, followed by one full 2 × 3.5 inch
            tag label per serial, twelve per page. Serials look like
            WCP01M0103000001 (product, gender, colour, size, piece no) and carry on from the last one printed for
            that variant. Asking for serials already generated brings up a prompt first.
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded px-3 py-2 flex items-center gap-2">
            <AlertCircle size={15} /> {error}
          </p>
        )}

        {catalog ? (
          <>
            <section>
              <SectionTitle>Build a batch</SectionTitle>
              <StickerBatch catalog={catalog} onCatalogChange={setCatalog} onPrinted={onPrinted} />
            </section>
            <section>
              <SectionTitle>Or upload an Excel file</SectionTitle>
              <StickerExcelUpload catalog={catalog} onPrinted={onPrinted} />
            </section>
          </>
        ) : (
          !error && <p className="text-sm text-[var(--text-muted)]">Loading products…</p>
        )}

        <section>
          <SectionTitle>Download history</SectionTitle>
          <SerialHistory refreshKey={printCount} />
        </section>

        <details>
          <summary className="cursor-pointer text-xs font-medium tracking-wider uppercase text-[var(--text-muted)] mb-3">
            Custom range (any prefix, one copy each)
          </summary>
          <CustomRangeForm />
        </details>
      </div>
    </div>
  );
}
