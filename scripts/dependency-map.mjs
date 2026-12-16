#!/usr/bin/env node

/**
 * Unisono Dependency Map Generator
 * Creates a visual dependency map of the project's source files
 */

import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ROOT = process.cwd();
const SRC_DIR = 'src';
const OUTPUT_FILE = 'dependency-map.html';

const ANALYZE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const EXCLUDE_DIRS = ['node_modules', 'out', '.vite', 'public'];
const EXCLUDE_NAMES = ['index.ts', 'index.tsx', 'main.tsx', 'App.tsx'];

function extractImports(filePath) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const imports = [];
    const importRegex = /import\s+.*from\s+['"]([^'"]+)['"]/g;
    const requireRegex = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

    let match;
    while ((match = importRegex.exec(content)) !== null) imports.push(match[1]);
    while ((match = requireRegex.exec(content)) !== null) imports.push(match[1]);

    return imports;
}

function resolveImport(importPath, sourceFile) {
    if (!importPath.startsWith('.') && !importPath.startsWith('@')) {
        return { path: importPath, isExternal: true };
    }
    if (importPath.startsWith('@')) {
        const parts = importPath.split('/');
        if (parts[0] === '@') {
            const resolved = path.join(PROJECT_ROOT, 'src', parts[1], parts.slice(2).join('/'));
            return { path: resolved, isExternal: false };
        }
    }
    const sourceDir = path.dirname(sourceFile);
    const resolved = path.resolve(sourceDir, importPath);
    const extensions = ['.ts', '.tsx', '.js', '.jsx', '/index'];
    for (const ext of extensions) {
        try {
            const fullPath = ext === '/index' ? resolved + '/index' : resolved + ext;
            if (fs.existsSync(fullPath)) return { path: fullPath, isExternal: false };
        } catch {
            // Ignore resolution errors
        }
    }
    return { path: importPath, isExternal: true };
}

function scanSourceFiles(dir, depth = 0) {
    const files = [];
    if (depth > 10) return files;
    try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory() && !EXCLUDE_DIRS.includes(entry.name)) {
                files.push(...scanSourceFiles(fullPath, depth + 1));
            } else if (entry.isFile() && ANALYZE_EXTENSIONS.includes(path.extname(entry.name))) {
                if (!EXCLUDE_NAMES.includes(entry.name)) files.push(fullPath);
            }
        }
    } catch {
        // Ignore directory read errors
    }
    return files;
}

function buildDependencyGraph(files) {
    const nodes = new Map();
    const edges = [];
    const externalDeps = new Map();

    // First pass: register all source files
    for (const file of files) {
        const relativePath = path.relative(PROJECT_ROOT, file);
        nodes.set(relativePath, {
            name: path.basename(file),
            relativePath,
            imports: [],
            isExternal: false
        });
    }

    // Second pass: process imports
    for (const file of files) {
        const relativePath = path.relative(PROJECT_ROOT, file);
        const imports = extractImports(file);

        for (const importPath of imports) {
            const { path: resolved, isExternal } = resolveImport(importPath, file);
            nodes.get(relativePath).imports.push(importPath);

            if (isExternal) {
                if (!externalDeps.has(resolved)) {
                    externalDeps.set(resolved, {
                        name: resolved,
                        relativePath: 'external:' + resolved,
                        imports: [],
                        isExternal: true
                    });
                }
                edges.push({ from: relativePath, to: 'external:' + resolved });
            } else {
                const resolvedRelative = path.relative(PROJECT_ROOT, resolved);
                if (nodes.has(resolvedRelative)) {
                    edges.push({ from: relativePath, to: resolvedRelative });
                } else {
                    // File exists but not in our scan (maybe in node_modules)
                    nodes.set(resolvedRelative, {
                        name: resolvedRelative.split('/').pop() || resolvedRelative,
                        relativePath: resolvedRelative,
                        imports: [],
                        isExternal: false,
                    });
                    edges.push({ from: relativePath, to: resolvedRelative });
                }
            }
        }
    }

    // Add external dependencies as nodes
    for (const node of externalDeps.values()) {
        nodes.set(node.relativePath, node);
    }

    return { nodes: Array.from(nodes.values()), edges };
}

function generateHTML(nodes, edges) {
    const sourceCount = nodes.filter(n => !n.isExternal).length;
    const externalCount = nodes.filter(n => n.isExternal).length;

    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Unisono Dependency Map</title>
<script src="https://d3js.org/d3.v7.min.js"></script>
<style>
body {font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:20px;background:#1a1a2e;color:#eee}
.container{max-width:1400px;margin:0 auto}h1{text-align:center;margin-bottom:10px}
.stats{text-align:center;margin-bottom:20px;color:#888}
#chart{width:100%;height:800px;border:1px solid #333;border-radius:8px;background:#16213e}
.node{cursor:pointer;stroke:#fff;stroke-width:1.5px}
.node.external{fill:#e94560}.node.source{fill:#0f3460}.node.central{fill:#ffc107}
.link{fill:none;stroke:#666;stroke-width:1px}
.tooltip{position:absolute;padding:10px;background:#333;border:1px solid #666;border-radius:5px;color:#fff;font-size:12px;pointer-events:none;max-width:300px;z-index:100}
.node-label{font-size:10px;pointer-events:none;fill:#fff}
.node-box{background:rgba(0,0,0,0.5);padding:4px 8px;border-radius:3px;font-size:11px}
.legend{display:flex;gap:20px;justify-content:center;margin:10px 0}
.legend-item{display:flex;align-items:center;gap:8px;font-size:12px}
.legend-color{width:20px;height:20px;border-radius:4px}
</style></head><body><div class="container"><h1>🔗 Unisono Dependency Map</h1>
<div class="stats">${nodes.length} files (${sourceCount} source + ${externalCount} external) • ${edges.length} dependencies</div>
<div class="legend">
<div class="legend-item"><div class="legend-color" style="background:#0f3460"></div>Source Files</div>
<div class="legend-item"><div class="legend-color" style="background:#e94560"></div>External Deps</div>
<div class="legend-item"><div class="legend-color" style="background:#ffc107"></div>High Connectivity</div>
</div>
<div id="chart"></div></div><script>
const nodes=${JSON.stringify(nodes)};const edges=${JSON.stringify(edges)};
const width=1200,height=800;
const svg=d3.select('#chart').append('svg').attr('width',width).attr('height',height);
const g=svg.append('g');
const linkForce=d3.forceLink(edges).id(d=>d.relativePath).distance(120);
const simulation=d3.forceSimulation(nodes).force('link',linkForce).force('charge',d3.forceManyBody().strength(-400)).force('center',d3.forceCenter(width/2,height/2)).force('collision',d3.forceCollide().radius(60));
const links=g.selectAll('line').data(edges).enter().append('line').attr('class','link').attr('stroke-width',d=>Math.sqrt(d.source.imports.length||1)*0.5);
const nodeGroups=g.selectAll('g').data(nodes).enter().append('g')
.call(d3.drag().on('start',function(event,d){if(!event.active)simulation.alphaTarget(0.3).restart();d.fx=d.x;d.fy=d.y;})
.on('drag',function(event,d){d.fx=event.x;d.fy=event.y;}).on('end',function(event,d){if(!event.active)simulation.alphaTarget(0);d.fx=null;d.fy=null;}));
nodeGroups.selectAll('rect').data(nodes).enter().append('rect')
.attr('class',d=>'node '+(d.isExternal?'external':(d.imports.length>5?'central':'source'))).attr('width',140).attr('height',45).attr('x',-70).attr('y',-22).attr('rx',6).attr('ry',6);
nodeGroups.selectAll('text').data(nodes).enter().append('text')
.attr('class','node-label').attr('text-anchor','middle').attr('dy',6)
.text(d=>d.name.length>22?d.name.slice(0,19)+'...':d.name);
simulation.on('tick',()=>{links.attr('x1',d=>d.source.x).attr('y1',d=>d.source.y).attr('x2',d=>d.target.x).attr('y2',d=>d.target.y);
nodeGroups.attr('transform',d=>'translate('+d.x+','+d.y+')');});
const tooltipDiv=document.createElement('div');tooltipDiv.className='tooltip';tooltipDiv.style.display='none';document.body.appendChild(tooltipDiv);
nodeGroups.on('mouseover',function(event,d){tooltipDiv.style.display='block';tooltipDiv.innerHTML='<div class="node-box"><strong>'+d.name+'</strong><div style="margin-top:5px;">'+d.relativePath+'</div><div style="color:#888;margin-top:5px;">'+d.imports.length+' imports</div><div style="color:#ffc107;margin-top:5px;">'+(d.isExternal?'External dependency':'Internal module')+'</div></div>';})
.on('mousemove',function(event){tooltipDiv.style.left=(event.pageX+10)+'px';tooltipDiv.style.top=(event.pageY+10)+'px';})
.on('mouseout',function(){tooltipDiv.style.display='none';});
</script></body></html>`;
}

console.log('Scanning source files...');
const files = scanSourceFiles(path.join(PROJECT_ROOT, SRC_DIR));
console.log('Found ' + files.length + ' source files');

console.log('Building dependency graph...');
const graph = buildDependencyGraph(files);
console.log('Graph built: ' + graph.nodes.length + ' nodes, ' + graph.edges.length + ' edges');

console.log('Generating ' + OUTPUT_FILE + '...');
fs.writeFileSync(path.join(PROJECT_ROOT, OUTPUT_FILE), generateHTML(graph.nodes, graph.edges));
console.log('Done! Open ' + OUTPUT_FILE + ' in your browser.');

console.log('Summary:');
console.log('  Source files: ' + graph.nodes.filter(n => !n.isExternal).length);
console.log('  External dependencies: ' + graph.nodes.filter(n => n.isExternal).length);