// The runbooks' stylesheet, from the legacy generator (styles/pdf/default.css), for both the HTML and the PDF.
export const RUNBOOK_STYLESHEET = `/* Bold Technical PDF Style for Runbook System */

/* Page setup */
@page {
    size: A4;
    margin: 0.75in;
    
    @top-left {
        content: "NETWORK DEPLOYMENT RUNBOOK";
        font-size: 10pt;
        color: #ff6b35;
        font-weight: bold;
        text-transform: uppercase;
    }
    
    @top-right {
        content: "PAGE " counter(page) " OF " counter(pages);
        font-size: 10pt;
        color: #ff6b35;
        font-weight: bold;
    }
    
    @bottom-center {
        content: "GENERATED: " string(generated-date);
        font-size: 9pt;
        color: #666;
        text-transform: uppercase;
        letter-spacing: 1px;
    }
}

/* Base typography */
body {
    font-family: 'Segoe UI', 'Roboto', 'Arial Black', sans-serif;
    line-height: 1.6;
    color: #1a1a1a;
    font-size: 11pt;
    margin: 0;
    padding: 0;
    background-color: #ffffff;
}

/* Headings */
h1 {
    font-size: 28pt;
    color: #000000;
    border-bottom: 4px solid #ff6b35;
    padding-bottom: 12px;
    margin-top: 0;
    margin-bottom: 25px;
    page-break-after: avoid;
    font-weight: 900;
    text-transform: uppercase;
    letter-spacing: 2px;
}

h2 {
    font-size: 20pt;
    color: #1a1a1a;
    border-bottom: 3px solid #333333;
    padding-bottom: 8px;
    margin-top: 30px;
    margin-bottom: 18px;
    page-break-after: avoid;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 1px;
}

h3 {
    font-size: 16pt;
    color: #ff6b35;
    margin-top: 25px;
    margin-bottom: 12px;
    page-break-after: avoid;
    font-weight: 700;
    text-transform: uppercase;
    border-left: 4px solid #ff6b35;
    padding-left: 12px;
}

h4 {
    font-size: 14pt;
    color: #333333;
    margin-top: 20px;
    margin-bottom: 10px;
    page-break-after: avoid;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

/* Paragraphs and text */
p {
    margin-bottom: 12px;
    text-align: justify;
    font-weight: 500;
}

/* Code blocks */
pre {
    background-color: #f8f8f8;
    border: 1px solid #d0d0d0;
    border-radius: 4px;
    padding: 15px;
    margin: 15px 0;
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: 10pt;
    line-height: 1.4;
    overflow-x: auto;
    page-break-inside: avoid;
    color: #000000;
    font-weight: normal;
    /* Handle long strings like SHA-512 hashes */
    word-wrap: break-word;
    word-break: break-all;
    white-space: pre-wrap;
}

code {
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: 9pt;
    color: #000000;
    font-weight: normal;
    /* Handle long strings like SHA-512 hashes */
    word-wrap: break-word;
    word-break: break-all;
}

/* Tables */
table {
    width: 100%;
    border-collapse: collapse;
    margin: 20px 0;
    font-size: 8pt;
    page-break-inside: auto;
    border: 2px solid #333333;
    table-layout: fixed;
}

th, td {
    border: 1px solid #333333;
    padding: 6px 8px;
    text-align: left;
    vertical-align: top;
    font-weight: 500;
    word-wrap: break-word;
    overflow-wrap: break-word;
    hyphens: auto;
    line-height: 1.3;
    font-size: 8pt;
}

th {
    background-color: #1a1a1a;
    font-weight: 800;
    color: #ffffff;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    page-break-after: avoid;
    font-size: 7pt;
    padding: 6px 8px;
}

tr {
    page-break-inside: avoid;
    page-break-after: auto;
}

tr:nth-child(even) {
    background-color: #f5f5f5;
}

tr:hover {
    background-color: #ffe8df;
}

/* Prevent orphaned table headers */
thead {
    display: table-header-group;
}

tbody {
    display: table-row-group;
}

/* Images */
img {
    max-width: 100%;
    height: auto;
    display: block;
    margin: 20px auto;
    page-break-inside: avoid;
}

/* Lists */
ul, ol {
    margin-bottom: 12px;
    padding-left: 25px;
}

li {
    margin-bottom: 6px;
    font-weight: 500;
}

/* Task lists */
ul.task-list {
    list-style: none;
    padding-left: 0;
}

ul.task-list li {
    position: relative;
    padding-left: 30px;
    font-weight: 600;
}

ul.task-list li input[type="checkbox"] {
    position: absolute;
    left: 0;
    top: 5px;
    transform: scale(1.2);
}

/* Blockquotes */
blockquote {
    border-left: 6px solid #ff6b35;
    margin: 20px 0;
    padding: 15px 25px;
    background-color: #fff8f5;
    color: #1a1a1a;
    font-style: normal;
    font-weight: 600;
    border-radius: 0;
    border: 1px solid #ff6b35;
}

/* Links */
a {
    color: #ff6b35;
    text-decoration: none;
    font-weight: 600;
}

a:hover {
    text-decoration: underline;
    color: #e55a2e;
}

/* Strong and emphasis */
strong, b {
    font-weight: 800;
    color: #000000;
    text-transform: uppercase;
}

em, i {
    font-style: italic;
    color: #ff6b35;
    font-weight: 600;
}

/* Horizontal rules */
hr {
    border: none;
    border-top: 3px solid #ff6b35;
    margin: 30px 0;
    page-break-after: avoid;
}

/* Syntax highlighting */
.highlight {
    background-color: #f8f8f8;
    border: 1px solid #d0d0d0;
    border-radius: 4px;
    padding: 15px;
    margin: 15px 0;
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: 10pt;
    line-height: 1.4;
    overflow-x: auto;
    page-break-inside: avoid;
}

/* Specific syntax highlighting colors */
.highlight .k { color: #0000ff; font-weight: bold; } /* Keyword */
.highlight .s { color: #008000; font-weight: normal; } /* String */
.highlight .c { color: #808080; font-style: italic; } /* Comment */
.highlight .n { color: #000000; } /* Name */
.highlight .o { color: #000000; font-weight: normal; } /* Operator */
.highlight .p { color: #000000; } /* Punctuation */

/* Table of contents */
.toc {
    background-color: #f8f8f8;
    border: 3px solid #333333;
    border-radius: 0;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #1a1a1a;
}

.toc ul {
    list-style: none;
    padding-left: 0;
}

.toc li {
    margin-bottom: 8px;
    font-weight: 600;
}

.toc a {
    color: #1a1a1a;
    text-decoration: none;
    text-transform: uppercase;
    letter-spacing: 0.5px;
}

.toc a:hover {
    color: #ff6b35;
    text-decoration: underline;
}

/* Special sections */
.overview {
    background-color: #fff8f5;
    border: 3px solid #ff6b35;
    border-radius: 0;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #1a1a1a;
    font-weight: 600;
}

.warning {
    background-color: #ff4444;
    border: 3px solid #cc0000;
    border-radius: 0;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #ffffff;
    font-weight: 700;
    text-transform: uppercase;
}

.error {
    background-color: #cc0000;
    border: 3px solid #990000;
    border-radius: 0;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #ffffff;
    font-weight: 800;
    text-transform: uppercase;
}

.success {
    background-color: #00aa00;
    border: 3px solid #008800;
    border-radius: 0;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #ffffff;
    font-weight: 700;
    text-transform: uppercase;
}

/* Page breaks */
.page-break {
    page-break-after: always;
}

.no-break {
    page-break-inside: avoid;
}

/* Device information box */
.device-info {
    background-color: #f8fff8;
    border-left: 6px solid #00aa00;
    border: 2px solid #00aa00;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #1a1a1a;
    font-weight: 600;
}

.device-info h4 {
    margin-top: 0;
    color: #00aa00;
    text-transform: uppercase;
    font-weight: 800;
}

/* Network configuration section */
.network-config {
    background-color: #fff8f5;
    border-left: 6px solid #ff6b35;
    border: 2px solid #ff6b35;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #1a1a1a;
    font-weight: 600;
}

.network-config h4 {
    margin-top: 0;
    color: #ff6b35;
    text-transform: uppercase;
    font-weight: 800;
}

/* Security section */
.security-config {
    background-color: #fff5f5;
    border-left: 6px solid #cc3300;
    border: 2px solid #cc3300;
    padding: 20px;
    margin: 25px 0;
    page-break-inside: avoid;
    color: #1a1a1a;
    font-weight: 600;
}

.security-config h4 {
    margin-top: 0;
    color: #cc3300;
    text-transform: uppercase;
    font-weight: 800;
}

/* Form field styling */
.signature-line {
    border: none;
    border-bottom: 2px solid #333;
    width: 300px;
    height: 1.2em;
    display: inline-block;
    margin-left: 8px;
    margin-bottom: 2px;
    vertical-align: text-bottom;
    background: transparent;
    page-break-inside: avoid;
}

.form-field {
    border: none;
    border-bottom: 1px solid #333;
    width: 200px;
    height: 1.2em;
    display: inline-block;
    margin-left: 8px;
    margin-bottom: 2px;
    vertical-align: text-bottom;
    background: transparent;
}

/* Print specific styles */
@media print {
    body {
        font-size: 10pt;
    }
    
    h1 {
        font-size: 24pt;
    }
    
    h2 {
        font-size: 18pt;
    }
    
    h3 {
        font-size: 14pt;
    }
    
    pre, code {
        font-size: 8pt;
    }
    
    table {
        font-size: 7pt;
    }
    
    th, td {
        font-size: 7pt;
        padding: 5px 6px;
    }
    
    /* PDF-specific form field styling */
    .signature-line {
        border-bottom: 2px solid #000000;
    }
    
    .form-field {
        border-bottom: 1px solid #000000;
    }
} `;
