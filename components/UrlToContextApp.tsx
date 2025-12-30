import React, { useState } from 'react';
import { 
  FileText, 
  Github, 
  Globe, 
  ArrowRight, 
  Loader2, 
  Download, 
  CheckCircle, 
  AlertCircle,
  Copy,
  Terminal,
  Layers,
  ShieldAlert,
  AlertTriangle
} from 'lucide-react';

/**
 * UTILITIES & LOGIC
 */

// --- Markdown Converter ---
const convertToMarkdown = (htmlContent: string, baseUrl: string = ''): string => {
  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlContent, 'text/html');

  // Sanitize
  const selectorsToRemove = [
    'script', 'style', 'nav', 'footer', 'iframe', 'noscript', 
    'svg', 'form', 'button', 'input', '.ad', '.ads', '.popup', 'header',
    '[role="alert"]', '[aria-live="assertive"]'
  ];
  selectorsToRemove.forEach(sel => {
    doc.querySelectorAll(sel).forEach(el => el.remove());
  });

  let markdown = '';

  const processNode = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.trim();
      if (text) markdown += text + ' ';
      return;
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      // Block Handling
      if (['div', 'p', 'article', 'section', 'main'].includes(tag)) markdown += '\n\n';
      if (tag === 'br') markdown += '\n';
      if (tag.startsWith('h')) markdown += `\n\n${'#'.repeat(parseInt(tag[1]))} `;
      if (tag === 'li') markdown += '\n- ';
      if (tag === 'pre') markdown += '\n```\n';
      if (tag === 'blockquote') markdown += '\n> ';
      if (tag === 'code') markdown += '`';
      if (tag === 'hr') markdown += '\n---\n';

      // Process children
      el.childNodes.forEach(processNode);

      // Closing Block Handling
      if (tag === 'pre') markdown += '\n```\n';
      if (tag === 'code') markdown += '`';
      if (tag === 'a') {
        const href = el.getAttribute('href');
        if (href) {
            // Resolve relative URLs if base is provided
            let fullUrl = href;
            if (baseUrl && !href.startsWith('http') && !href.startsWith('#')) {
                try {
                    fullUrl = new URL(href, baseUrl).href;
                } catch (e) { /* ignore invalid URLs */ }
            }
            if (fullUrl.startsWith('http')) {
              markdown += ` (${fullUrl}) `;
            }
        }
      }
    }
  };

  // Improved Content Selector Strategy
  // 1. Semantic Tags
  let mainContent = doc.querySelector('main') || doc.querySelector('article');
  
  // 2. Common ID/Class Names for SPAs (Next.js, React, Vue)
  if (!mainContent) {
    mainContent = doc.querySelector('#__next') || 
                  doc.querySelector('#root') || 
                  doc.querySelector('#app') || 
                  doc.querySelector('.markdown-body') || 
                  doc.querySelector('.content');
  }

  // 3. Fallback to Body
  if (!mainContent) mainContent = doc.body;

  if (mainContent) {
    processNode(mainContent);
  }

  return markdown.replace(/\n\s+\n/g, '\n\n').trim();
};

// --- API Logic (Simulating Server Actions) ---

interface ProcessResult {
  title: string;
  url: string;
  date: string;
  metadata: string;
  content: string;
  warning?: string;
}

// Fetch with strict timeout to prevent hanging
const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeout = 10000) => {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
};

// Robust Proxy Fetcher with Fallback
const fetchViaProxy = async (targetUrl: string, onStatus?: (msg: string) => void) => {
  let errors: string[] = [];

  // Strategy 1: AllOrigins (Often best for JSON wrappers)
  try {
    if (onStatus) onStatus("Attempting via primary proxy...");
    const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
    const response = await fetchWithTimeout(proxyUrl);
    
    if (response.ok) {
      const data = await response.json();
      if (data.contents && data.contents.length > 0) return data.contents;
    }
    errors.push("Primary proxy returned empty content");
  } catch (e: any) {
    console.warn("Primary proxy failed", e);
    errors.push(`Primary proxy error: ${e.message}`);
  }

  // Strategy 2: CorsProxy.io (High performance, raw HTML)
  try {
    if (onStatus) onStatus("Trying backup proxy (corsproxy.io)...");
    const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`;
    const response = await fetchWithTimeout(proxyUrl);
    
    if (response.ok) {
      const text = await response.text();
      if (text.length > 0) return text;
    }
    errors.push("Backup proxy returned empty content");
  } catch (e: any) {
    console.warn("Backup proxy failed", e);
    errors.push(`Backup proxy error: ${e.message}`);
  }

  throw new Error(`Failed to access ${targetUrl}. Sites like documentation often block bots/proxies. \nDebug info: ${errors.join(', ')}`);
};

const processGithubRepo = async (
    url: string, 
    deepScrape: boolean, 
    onStatus: (status: string) => void
): Promise<ProcessResult> => {
  const match = url.match(/github\.com\/([^\/]+)\/([^\/]+)/);
  if (!match) throw new Error("Invalid GitHub Repository URL");
  
  const [, owner, repo] = match;
  const baseUrl = `https://api.github.com/repos/${owner}/${repo}`;

  onStatus("Fetching repository metadata...");
  const repoRes = await fetch(baseUrl);
  if (!repoRes.ok) throw new Error("Repository not found or private");
  const repoData = await repoRes.json();

  onStatus("Fetching README...");
  let readmeContent = "";
  try {
    const readmeRes = await fetch(`${baseUrl}/readme`);
    if (readmeRes.ok) {
      const readmeJson = await readmeRes.json();
      readmeContent = atob(readmeJson.content);
    }
  } catch (e) {
    readmeContent = "No README.md found.";
  }

  onStatus("Fetching file tree...");
  let treeStructure = "";
  let deepContent = "";
  
  try {
    const treeRes = await fetch(`${baseUrl}/git/trees/${repoData.default_branch}?recursive=1`);
    if (treeRes.ok) {
      const treeJson = await treeRes.json();
      const files = treeJson.tree;
      
      // Build structure visualization
      treeStructure = files.slice(0, 50).map((f: any) => `- [${f.type === 'tree' ? 'DIR' : 'FILE'}] ${f.path}`).join('\n');
      if (files.length > 50) treeStructure += `\n... (${files.length - 50} more files)`;

      // Deep Scrape: Fetch content of top 3 text files
      if (deepScrape) {
        onStatus("Deep Scrape: Fetching file contents...");
        const textFiles = files
            .filter((f: any) => f.type === 'blob' && f.path.match(/\.(md|js|ts|tsx|json|txt|py|rs|go)$/))
            .slice(0, 3); // Limit to 3 files

        for (const file of textFiles) {
            onStatus(`Reading ${file.path}...`);
            try {
                // Fetch raw content
                const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${repoData.default_branch}/${file.path}`;
                const fileRes = await fetch(rawUrl);
                if (fileRes.ok) {
                    const text = await fileRes.text();
                    deepContent += `\n\n## File: ${file.path}\n\`\`\`\n${text.slice(0, 3000)}${text.length > 3000 ? '\n... (truncated)' : ''}\n\`\`\``;
                }
            } catch (e) {
                console.error("Failed to fetch file content", e);
            }
        }
      }
    }
  } catch (e) {
    treeStructure = "Could not fetch file tree.";
  }

  return {
    title: repoData.full_name,
    url: repoData.html_url,
    date: new Date().toISOString(),
    metadata: `Description: ${repoData.description || "No description"}\nStars: ${repoData.stargazers_count} | Forks: ${repoData.forks_count}`,
    content: `## Repository Structure\n${treeStructure}\n\n## README.md\n${readmeContent}${deepContent}`
  };
};

const processGenericUrl = async (
    url: string, 
    deepScrape: boolean, 
    onStatus: (status: string) => void
): Promise<ProcessResult> => {
  
  onStatus("Connecting to proxy...");
  const html = await fetchViaProxy(url, onStatus);

  onStatus("Parsing content...");
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const title = doc.title || "Untitled Page";
  const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') || "No description found.";

  // Validate Content
  const textContent = doc.body.textContent || "";
  if (textContent.includes("Enable JavaScript") || textContent.includes("Please verify you are a human")) {
      throw new Error("Site blocked by Bot Protection (Cloudflare/Captcha). Cannot scrape via client-side proxy.");
  }

  let markdown = convertToMarkdown(html, url);
  let warning = undefined;

  // Warning for empty content (SPA issue)
  if (markdown.length < 200) {
      warning = "Content is unusually short. This site might be a Single Page App (SPA) that requires JavaScript to render, which is limited in this demo environment.";
      // Fallback: Try to dump the raw body text just in case structure parsing failed
      markdown += "\n\n### Raw Text Fallback\n" + (doc.body.innerText || "").slice(0, 1000);
  }

  markdown = `## Page: Main (${url})\n\n` + markdown;

  if (deepScrape && !warning) {
    onStatus("Deep Scrape: Scanning for links...");
    // Find all 'a' tags
    const links = Array.from(doc.querySelectorAll('a'))
        .map(a => a.getAttribute('href'))
        .filter(href => href && !href.startsWith('#') && !href.startsWith('mailto:') && !href.startsWith('tel:'))
        .map(href => {
            try {
                return new URL(href!, url).href;
            } catch { return null; }
        })
        .filter((href): href is string => {
            if (!href) return false;
            try {
                const targetOrigin = new URL(href).origin;
                const sourceOrigin = new URL(url).origin;
                const badPaths = ['/login', '/signup', '/register', '/cart', '/checkout', '/account', '/signin', '/auth'];
                const isBadPath = badPaths.some(p => href.includes(p));
                return targetOrigin === sourceOrigin && href !== url && !isBadPath;
            } catch { return false; }
        });

    // Deduplicate
    const uniqueLinks = Array.from(new Set(links)).slice(0, 3);

    if (uniqueLinks.length > 0) {
        onStatus(`Found ${uniqueLinks.length} relevant pages. Scraping...`);
        
        const subPagePromises = uniqueLinks.map(async (subUrl, idx) => {
            try {
                onStatus(`Fetching sub-page ${idx + 1}/${uniqueLinks.length}...`);
                const subHtml = await fetchViaProxy(subUrl);
                const subMd = convertToMarkdown(subHtml || '', subUrl);
                return `\n\n---\n\n## Sub-page: ${subUrl}\n\n${subMd}`;
            } catch (e) {
                return `\n\n---\n\n## Sub-page: ${subUrl}\n\n(Failed to scrape content)`;
            }
        });

        const subPagesContent = await Promise.all(subPagePromises);
        markdown += subPagesContent.join('');
    } else {
        onStatus("No relevant sub-pages found.");
    }
  }

  return {
    title,
    url,
    date: new Date().toISOString(),
    metadata: description,
    content: markdown,
    warning
  };
};

/**
 * MAIN COMPONENT
 */
export default function UrlToContextApp() {
  const [url, setUrl] = useState("");
  const [deepScrape, setDeepScrape] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState("Processing...");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    setLoading(true);
    setError(null);
    setResult(null);
    setWarning(null);
    setStatusText("Initializing...");

    try {
      let data: ProcessResult;
      
      await new Promise(r => setTimeout(r, 100));

      if (url.includes("github.com")) {
        data = await processGithubRepo(url, deepScrape, setStatusText);
      } else {
        data = await processGenericUrl(url, deepScrape, setStatusText);
      }

      setStatusText("Formatting output...");
      setWarning(data.warning || null);

      // Format for AI Agents
      const finalMarkdown = `# Context Source: ${data.title}
**Source URL:** ${data.url}
**Date Fetched:** ${data.date}
**Deep Scrape:** ${deepScrape ? 'Enabled' : 'Disabled'}

## Metadata
${data.metadata}

${data.warning ? `> **WARNING:** ${data.warning}` : ''}

## Core Content
${data.content}`;

      setResult(finalMarkdown);
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const blob = new Blob([result], { type: 'text/markdown' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'context.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopy = () => {
    if (result) {
      const textArea = document.createElement("textarea");
      textArea.value = result;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      // alert("Copied to clipboard!"); 
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans p-6 md:p-12 flex flex-col items-center">
      
      {/* Header */}
      <div className="w-full max-w-4xl mb-12 text-center space-y-4">
        <div className="inline-flex items-center justify-center p-3 bg-white rounded-xl shadow-sm border border-slate-200 mb-4">
          <Terminal className="w-6 h-6 text-indigo-600 mr-2" />
          <span className="font-semibold text-slate-700">Next.js 16 Arch Demo</span>
        </div>
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-slate-900">
          URL <span className="text-indigo-600">to</span> Context
        </h1>
        <p className="text-lg text-slate-600 max-w-2xl mx-auto">
          Convert any webpage or GitHub repository into clean, AI-ready Markdown. 
          Optimized for LLM context windows.
        </p>
      </div>

      {/* Main Card */}
      <div className="w-full max-w-4xl bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        
        {/* Input Section */}
        <div className="p-8 border-b border-slate-100 bg-slate-50/50">
          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-grow">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  {url.includes('github.com') ? (
                    <Github className="h-5 w-5 text-slate-400" />
                  ) : (
                    <Globe className="h-5 w-5 text-slate-400" />
                  )}
                </div>
                <input
                  type="url"
                  required
                  className="block w-full pl-10 pr-3 py-4 border border-slate-300 rounded-xl leading-5 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all shadow-sm"
                  placeholder="https://example.com or https://github.com/user/repo"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className={`flex items-center justify-center py-4 px-8 border border-transparent text-base font-medium rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-all shadow-md min-w-[200px] ${
                  loading ? 'opacity-75 cursor-not-allowed' : ''
                }`}
              >
                {loading ? (
                  <>
                    <Loader2 className="animate-spin -ml-1 mr-2 h-5 w-5" />
                    <span className="truncate max-w-[120px]">{statusText}</span>
                  </>
                ) : (
                  <>
                    Generate Context
                    <ArrowRight className="ml-2 h-5 w-5" />
                  </>
                )}
              </button>
            </div>

            {/* Controls */}
            <div className="flex items-center space-x-4">
              <label className="flex items-center space-x-3 cursor-pointer group">
                <div className={`w-10 h-6 flex items-center rounded-full p-1 transition-colors duration-300 ${deepScrape ? 'bg-indigo-600' : 'bg-slate-300'}`} onClick={() => setDeepScrape(!deepScrape)}>
                  <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-300 ${deepScrape ? 'translate-x-4' : ''}`}></div>
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-slate-700 group-hover:text-indigo-600 transition-colors flex items-center">
                    <Layers className="w-4 h-4 mr-1.5" />
                    Deep Scrape Mode
                  </span>
                  <span className="text-xs text-slate-500">
                    Recursively fetches relevant links (Website) or file contents (GitHub)
                  </span>
                </div>
              </label>
            </div>
          </form>
          
          {/* Hints */}
          <div className="mt-6 flex flex-wrap gap-2 text-sm text-slate-500 pt-4 border-t border-slate-200">
            <span className="bg-slate-100 text-slate-600 px-2 py-1 rounded border border-slate-200">
              Supported: Blogs, Docs, GitHub Repos
            </span>
            <span className="bg-amber-50 text-amber-700 px-2 py-1 rounded border border-amber-100 flex items-center">
              <ShieldAlert className="w-4 h-4 mr-1"/>
              Multi-Proxy Fallback Enabled
            </span>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="p-8 bg-red-50 flex items-start gap-3">
            <AlertCircle className="w-6 h-6 text-red-600 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="text-red-800 font-semibold">Generation Failed</h3>
              <p className="text-red-600 mt-1 whitespace-pre-line">{error}</p>
              <p className="text-red-500 text-sm mt-2">Try disabling "Deep Scrape" or checking if the URL is accessible.</p>
            </div>
          </div>
        )}

        {/* Warning State (Content Warning but not Error) */}
        {result && warning && (
           <div className="p-6 bg-amber-50 border-b border-amber-100 flex items-start gap-3">
           <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
           <div>
             <h3 className="text-amber-800 font-semibold">Content Warning</h3>
             <p className="text-amber-700 mt-1 text-sm">{warning}</p>
           </div>
         </div>
        )}

        {/* Success/Output State */}
        {result && !loading && !error && (
          <div className="flex flex-col h-[600px]">
            {/* Toolbar */}
            <div className="flex items-center justify-between px-6 py-3 border-b border-slate-100 bg-white">
              <div className="flex items-center space-x-2">
                <FileText className="w-5 h-5 text-indigo-600" />
                <span className="font-semibold text-slate-700">Preview.md</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium border border-green-200">
                  {result.length > 5000 ? 'Large Context' : 'Ready for LLM'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button 
                  onClick={handleCopy}
                  className="p-2 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors"
                  title="Copy to Clipboard"
                >
                  <Copy className="w-5 h-5" />
                </button>
                <button 
                  onClick={handleDownload}
                  className="flex items-center space-x-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition-colors shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .md</span>
                </button>
              </div>
            </div>
            
            {/* Content Area */}
            <div className="flex-1 bg-slate-50 p-6 overflow-hidden flex flex-col md:flex-row gap-6">
              <div className="flex-1 h-full overflow-auto bg-white rounded-lg border border-slate-200 shadow-inner p-6 font-mono text-sm leading-relaxed whitespace-pre-wrap text-slate-700">
                {result}
              </div>
            </div>
          </div>
        )}

        {/* Empty State */}
        {!result && !loading && !error && (
          <div className="p-16 text-center text-slate-400">
            <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <FileText className="w-8 h-8 text-slate-300" />
            </div>
            <p>Enter a URL above to generate context.</p>
          </div>
        )}
      </div>

      <div className="mt-12 text-center text-sm text-slate-400">
        <p>Built for Next.js 16 • React Server Components • Tailwind CSS</p>
      </div>
    </div>
  );
}