# MyInvoices

Issued invoices are immutable. Every update must preserve existing issued records, their original PDF bytes, and the links to their jobs. Keep existing document rendering versions compatible and test historical fixtures before publishing changes to invoices, PDFs, storage, or backups.

Record payments and reversals as append-only events. Correct an issued document by issuing a separately numbered replacement with a reference to the original. Keep the original available for download. Never use an update, migration, import, or restore to delete or edit an issued record already present in the browser.

Use synthetic business and payment data in development and tests. Keep real invoices and backups outside the repository.
