import React from 'react';
import { ChevronRight, ChevronDown, File, Folder } from 'lucide-react';

interface FileNode {
  name: string;
  type: 'file' | 'dir';
  children?: FileNode[];
  content?: string;
}

interface FileTreeProps {
  nodes: FileNode[];
  onFileClick?: (node: FileNode) => void;
}

const FileTreeNode: React.FC<{ node: FileNode; depth: number; onFileClick?: (n: FileNode) => void }> = ({
  node,
  depth,
  onFileClick,
}) => {
  const [open, setOpen] = React.useState(depth < 2);

  return (
    <div>
      <button
        className="flex items-center gap-1.5 py-0.5 px-1 rounded w-full text-left text-sm hover:bg-accent transition-colors"
        style={{ paddingLeft: depth * 16 + 4 }}
        onClick={() => (node.type === 'dir' ? setOpen(!open) : onFileClick?.(node))}
      >
        {node.type === 'dir' ? (
          open ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <span className="w-3.5" />
        )}
        {node.type === 'dir' ? (
          <Folder className="h-4 w-4 text-primary" />
        ) : (
          <File className="h-4 w-4 text-muted-foreground" />
        )}
        <span className="terminal-font text-xs">{node.name}</span>
      </button>
      {node.type === 'dir' && open && node.children?.map((child, i) => (
        <FileTreeNode key={i} node={child} depth={depth + 1} onFileClick={onFileClick} />
      ))}
    </div>
  );
};

export const FileTree: React.FC<FileTreeProps> = ({ nodes, onFileClick }) => (
  <div className="rounded-md border bg-card p-2">
    {nodes.map((node, i) => (
      <FileTreeNode key={i} node={node} depth={0} onFileClick={onFileClick} />
    ))}
  </div>
);
