import { AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';
import { getBuyItemCategory, getSimpleItemCategory, type BOMItem } from '../types/erp';
import { inferItemType } from '../utils/bomTree';
import { Field, inputCls } from './ui/Primitives';

export function findEngineeringItemByCode(
  code: string,
  boms: BOMItem[],
): BOMItem | undefined {
  const normalized = code.trim().toLowerCase();
  if (!normalized) return undefined;
  return boms.find((b) => b.itemCode.trim().toLowerCase() === normalized);
}

interface MaterialCodeLookupFieldProps {
  datalistId: string;
  label?: string;
  value: string;
  boms: BOMItem[];
  onChange: (nextCode: string, matchedItem: BOMItem | undefined) => void;
  disabled?: boolean;
  canCreateEngineeringItem?: boolean;
  onOpenEngineering?: () => void;
  documentLabel: 'PR' | 'PO';
}

export function MaterialCodeLookupField({
  datalistId,
  label = 'Material Code (Engineering Item)',
  value,
  boms,
  onChange,
  disabled = false,
  canCreateEngineeringItem = false,
  onOpenEngineering,
  documentLabel,
}: MaterialCodeLookupFieldProps) {
  const trimmed = value.trim();
  const matched = findEngineeringItemByCode(trimmed, boms);
  const isMissing = trimmed.length > 0 && !matched;

  return (
    <div className="space-y-2">
      <Field label={label} required>
        <input
          list={datalistId}
          type="text"
          required
          disabled={disabled}
          value={value}
          onChange={(e) => {
            const next = e.target.value;
            onChange(next, findEngineeringItemByCode(next, boms));
          }}
          placeholder="Type or select Engineering Item code..."
          autoComplete="off"
          className={`${inputCls} font-mono ${
            isMissing
              ? 'border-red-400 bg-red-50/40 focus:border-red-500'
              : matched
                ? 'border-emerald-400 bg-emerald-50/30 focus:border-emerald-600'
                : ''
          }`}
        />
        <datalist id={datalistId}>
          {boms.map((b) => {
            const cat = getSimpleItemCategory(inferItemType(b));
            const label = cat === 'Buy Item' ? `Buy Item · ${getBuyItemCategory(b)}` : cat;
            return (
              <option key={b.id} value={b.itemCode}>
                {b.partName} ({label})
              </option>
            );
          })}
        </datalist>
      </Field>

      {!trimmed && (
        <p className="text-[11px] text-slate-500">
          Enter an existing Engineering Item code to auto-fill the material description.
        </p>
      )}

      {matched && (
        <div
          className={`flex items-start gap-2 px-3 py-2 rounded-lg border text-[11px] ${
            matched.status === 'Obsolete'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {matched.status === 'Obsolete' ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
          )}
          <div>
            {(() => {
              const cat = getSimpleItemCategory(inferItemType(matched));
              const isBuy = cat === 'Buy Item';
              const buyCat = getBuyItemCategory(matched);
              return (
                <>
                  <span className="font-semibold">
                    Verified Item: <span className="font-mono">{matched.itemCode}</span>
                  </span>{' '}
                  · {isBuy ? `Buy Item (${buyCat})` : cat}
                  {isBuy && buyCat === 'Fixed Asset' && matched.usefulLifeYears
                    ? ` · ${matched.usefulLifeYears}y ${matched.depreciationMethod || 'Straight-Line'}`
                    : ''}
                  {!isBuy && matched.revision ? ` · ${matched.revision}` : ''}
                  {isBuy && (
                    <span className="block text-emerald-800/80 mt-0.5">
                      Buy Item: you can customize the description below (e.g. color, size, or model).
                    </span>
                  )}
                </>
              );
            })()}
            {matched.status === 'Obsolete' && (
              <span className="block font-medium text-amber-800 mt-0.5">
                Note: This item is marked Obsolete in Engineering. Confirm with Engineering before ordering.
              </span>
            )}
          </div>
        </div>
      )}

      {isMissing && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Material code <span className="font-mono">"{trimmed}"</span> does not exist in Engineering Items.
              </p>
              <p className="text-[11px] text-red-800/90 mt-0.5">
                {canCreateEngineeringItem
                  ? `Create this material code in Engineering → Items & BOMs first before submitting this ${documentLabel}.`
                  : `Please ask the Engineering Admin to create this material code in Engineering Items before submitting this ${documentLabel}.`}
              </p>
            </div>
          </div>
          {canCreateEngineeringItem && onOpenEngineering && (
            <button
              type="button"
              onClick={onOpenEngineering}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-white border border-red-300 rounded-md text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Engineering
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
