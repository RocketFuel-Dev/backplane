// The LOA stylesheet, from the legacy generator (runbook-cli.py, LOA_STYLESHEET). __ACCENT__,
// __LOGO_HEIGHT__ and __FOOTER__ are filled in by renderLoa.ts.
export const LOA_STYLESHEET = `
        @page {
            size: A4;
            margin: 15mm 18mm 14mm 18mm;
            @bottom-left {
                content: "__FOOTER__";
                font-family: Helvetica, Arial, sans-serif;
                font-size: 6.8pt;
                color: #8a939b;
            }
            @bottom-right {
                content: "Page " counter(page) " of " counter(pages);
                font-family: Helvetica, Arial, sans-serif;
                font-size: 7pt;
                color: #8a939b;
            }
        }

        body {
            margin: 0;
            padding: 0;
            font-family: Helvetica, Arial, sans-serif;
            font-size: 9.4pt;
            line-height: 1.42;
            color: #1f2933;
        }

        /* On screen there is no @page box, so mimic the printed page */
        @media screen {
            body {
                max-width: 174mm;
                margin: 32px auto;
                padding: 0 24px;
            }
        }

        p {
            margin: 0 0 2.2mm;
            text-align: justify;
        }

        strong {
            font-weight: 700;
            color: #12232e;
        }

        .mono {
            font-family: Consolas, "Courier New", monospace;
        }

        /* ---------- Letterhead ---------- */
        table.letterhead {
            width: 100%;
            border-collapse: collapse;
            border-bottom: 2.5pt solid __ACCENT__;
            page-break-inside: avoid;
        }

        table.letterhead > tr > td,
        table.letterhead td {
            padding: 0 0 2.4mm;
            vertical-align: middle;
        }

        td.letterhead-brand {
            width: 62%;
        }

        table.letterhead-brand-inner {
            border-collapse: collapse;
        }

        table.letterhead-brand-inner td {
            padding: 0;
            vertical-align: middle;
        }

        td.letterhead-logo-cell {
            width: __LOGO_HEIGHT__mm;
            padding-right: 4mm;
        }

        .letterhead-logo {
            display: block;
            height: __LOGO_HEIGHT__mm;
            width: auto;
        }

        td.letterhead-identity {
            width: 62mm;
        }

        .letterhead-name {
            font-size: 11.5pt;
            font-weight: 700;
            letter-spacing: 0.05em;
            line-height: 1.18;
            text-transform: uppercase;
            color: #12232e;
        }

        .letterhead-tagline {
            margin-top: 1mm;
            font-size: 7.4pt;
            letter-spacing: 0.14em;
            text-transform: uppercase;
            color: __ACCENT__;
        }

        td.letterhead-contact {
            text-align: right;
            font-size: 7.8pt;
            line-height: 1.5;
            color: #5b6770;
        }

        /* ---------- Document title ---------- */
        .doc-title {
            text-align: center;
            margin: 3.5mm 0 2.5mm;
        }

        .doc-title-main {
            font-size: 14pt;
            font-weight: 700;
            letter-spacing: 0.16em;
            text-transform: uppercase;
            color: #12232e;
        }

        .doc-title-sub {
            margin-top: 1.2mm;
            font-size: 8.8pt;
            letter-spacing: 0.05em;
            color: #5b6770;
        }

        /* ---------- Reference / date band ---------- */
        table.doc-meta {
            width: 100%;
            margin: 0 0 4mm;
            border-collapse: collapse;
            border-top: 0.75pt solid #d7dee2;
            border-bottom: 0.75pt solid #d7dee2;
            page-break-inside: avoid;
        }

        table.doc-meta td {
            padding: 1.8mm 4mm 1.8mm 0;
            vertical-align: top;
        }

        table.doc-meta td.meta-ref {
            width: 46%;
        }

        .meta-value.mono {
            font-size: 8.4pt;
        }

        .meta-label {
            font-size: 6.6pt;
            font-weight: 600;
            letter-spacing: 0.11em;
            text-transform: uppercase;
            color: #7a8791;
        }

        .meta-value {
            margin-top: 0.8mm;
            font-size: 8.8pt;
            font-weight: 700;
            color: #12232e;
        }

        /* ---------- Addressee / subject ---------- */
        table.address-block {
            width: 100%;
            margin-bottom: 3.5mm;
            border-collapse: collapse;
            page-break-inside: avoid;
        }

        table.address-block td {
            width: 50%;
            vertical-align: top;
            font-size: 9pt;
            line-height: 1.48;
        }

        td.address-to {
            padding: 0 6mm 0 0;
        }

        td.address-re {
            padding: 0 0 0 6mm;
            border-left: 0.75pt solid #d7dee2;
        }

        .address-label {
            margin-bottom: 1.2mm;
            font-size: 6.6pt;
            font-weight: 600;
            letter-spacing: 0.11em;
            text-transform: uppercase;
            color: #7a8791;
        }

        .address-name {
            font-weight: 700;
            color: #12232e;
        }

        .address-re-circuit {
            font-family: Consolas, "Courier New", monospace;
            font-weight: 700;
            color: #12232e;
        }

        /* ---------- Numbered sections ---------- */
        .section-heading {
            margin: 3.2mm 0 1.4mm;
            padding-bottom: 1mm;
            border-bottom: 0.75pt solid __ACCENT__;
            font-size: 8.6pt;
            font-weight: 700;
            letter-spacing: 0.085em;
            text-transform: uppercase;
            color: #12232e;
            page-break-after: avoid;
        }

        /* Paired columns: customer/authorized party, and the CFA spec block */
        table.columns {
            width: 100%;
            border-collapse: collapse;
            page-break-inside: avoid;
        }

        table.columns > tr > td.column,
        table.columns td.column {
            width: 50%;
            padding: 0 5mm 0 0;
            vertical-align: top;
        }

        table.columns td.column + td.column {
            padding: 0 0 0 5mm;
            border-left: 0.75pt solid #eef2f4;
        }

        table.columns td.column .section-heading {
            margin-top: 0;
        }

        table.columns td.column table.detail th {
            width: 27mm;
            padding-right: 3mm;
            font-size: 8pt;
            white-space: nowrap;
        }

        table.detail {
            width: 100%;
            border-collapse: collapse;
            page-break-inside: avoid;
        }

        table.detail th {
            width: 36mm;
            padding: 0.95mm 4mm 0.95mm 0;
            border-bottom: 0.5pt solid #eef2f4;
            font-size: 8.2pt;
            font-weight: 600;
            text-align: left;
            vertical-align: top;
            color: #5b6770;
        }

        table.detail td {
            padding: 0.95mm 0;
            border-bottom: 0.5pt solid #eef2f4;
            font-size: 9pt;
            vertical-align: top;
            color: #1f2933;
        }

        table.detail tr:last-child th,
        table.detail tr:last-child td {
            border-bottom: none;
        }

        ul.terms {
            margin: 1.5mm 0 0;
            padding-left: 5mm;
        }

        ul.terms li {
            margin-bottom: 0.9mm;
            font-size: 8.6pt;
            text-align: justify;
        }

        /* ---------- Closing ---------- */
        .closing {
            margin-top: 2mm;
            line-height: 1.42;
            page-break-inside: avoid;
        }

        .closing-salutation {
            margin-bottom: 1.5mm;
            font-size: 9.4pt;
        }

        .closing-name {
            font-size: 9.8pt;
            font-weight: 700;
            color: #12232e;
        }

        .closing-title,
        .closing-company {
            font-size: 8.8pt;
        }

        .closing-contact {
            margin-top: 0.8mm;
            font-size: 8.2pt;
            color: #5b6770;
        }

        /* ---------- Document control footer ---------- */
        /* Printed pages take the document-control line from the @bottom-left
           margin box above; this in-flow copy is for the HTML output only. */
        .doc-footer {
            margin-top: 3mm;
            padding-top: 1.6mm;
            border-top: 0.75pt solid #d7dee2;
            font-size: 7pt;
            letter-spacing: 0.03em;
            text-align: center;
            color: #8a939b;
        }

        @media print {
            .doc-footer {
                display: none;
            }
        }
`;
