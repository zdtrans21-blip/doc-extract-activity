'use strict';

/**
 * Битрикс24 присылает в обработчик `document_id` вида
 * ["crm", "Bitrix\\Crm\\Integration\\BizProc\\Document\\Dynamic", "DYNAMIC_<entityTypeId>_<id>"].
 * item_id берём по /_(\d+)$/, entityTypeId — из DYNAMIC_<entityTypeId>_<id>.
 */
function parseDocumentId(documentId) {
  const parts = Array.isArray(documentId) ? documentId : (documentId ? [documentId] : []);
  const last = parts.length ? String(parts[parts.length - 1]) : '';
  const dyn = last.match(/^DYNAMIC_(\d+)_(\d+)$/i);
  if (dyn) return { entityTypeId: Number(dyn[1]), itemId: Number(dyn[2]) };
  const idMatch = last.match(/_(\d+)$/);
  return { entityTypeId: null, itemId: idMatch ? Number(idMatch[1]) : null };
}

/** entityTypeId из document_type: ["crm", "...Dynamic", "DYNAMIC_<id>"]. */
function entityTypeIdFromDocumentType(documentType) {
  const parts = Array.isArray(documentType) ? documentType : (documentType ? [documentType] : []);
  const last = parts.length ? String(parts[parts.length - 1]) : '';
  const m = last.match(/^DYNAMIC_(\d+)$/i);
  return m ? Number(m[1]) : null;
}

module.exports = { parseDocumentId, entityTypeIdFromDocumentType };
