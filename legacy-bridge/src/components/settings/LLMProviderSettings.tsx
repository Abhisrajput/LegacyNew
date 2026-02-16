import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Bot, Plus, X, Eye, EyeOff, Loader2, Server, Zap } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { STAGE_NAMES } from '@/types/project';
import {
  addLLMProvider,
  deleteLLMProvider,
  listLLMProviders,
  listStageLLMConfigs,
  removeStageLLMConfig,
  setDefaultLLMProvider,
  upsertStageLLMConfig,
} from '@/lib/localPersistence';

interface LLMProvider {
  id: string;
  name: string;
  provider_type: string;
  base_url: string;
  api_key_encrypted: string;
  available_models: string[];
  is_default: boolean;
}

interface StageLLMConfig {
  id: string;
  stage_index: number;
  provider_id: string;
  model_name: string;
  temperature: number;
  max_tokens: number;
  role: 'primary' | 'validation';
}

const PRESET_PROVIDERS = [
  { name: 'OpenAI', base_url: 'https://api.openai.com/v1', models: ['gpt-5.2-codex', 'gpt-5.1-codex', 'gpt-5-codex', 'gpt-4o', 'gpt-4-turbo', 'gpt-4', 'gpt-3.5-turbo', 'o1-preview', 'o1-mini'] },
  { name: 'Anthropic', base_url: 'https://api.anthropic.com/v1', models: ['claude-3.5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-3-haiku-20240307'] },
  { name: 'Google AI', base_url: 'https://generativelanguage.googleapis.com/v1beta', models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'] },
  { name: 'Azure OpenAI', base_url: 'https://{resource}.openai.azure.com/openai/deployments/{deployment}', models: ['gpt-4o', 'gpt-4-turbo', 'gpt-4'] },
  { name: 'AWS Bedrock', base_url: 'https://bedrock-runtime.{region}.amazonaws.com', models: ['anthropic.claude-3-sonnet', 'anthropic.claude-3-haiku', 'amazon.titan-text-premier'] },
  { name: 'Ollama (Local)', base_url: 'http://localhost:11434/v1', models: ['llama3', 'codellama', 'mistral', 'mixtral'] },
  { name: 'Custom', base_url: '', models: [] },
];

interface Props {
  projectId: string;
}

const LLMProviderSettings: React.FC<Props> = ({ projectId }) => {
  const [providers, setProviders] = useState<LLMProvider[]>([]);
  const [stageConfigs, setStageConfigs] = useState<StageLLMConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // New provider form
  const [selectedPreset, setSelectedPreset] = useState('');
  const [newName, setNewName] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [newModels, setNewModels] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);

  useEffect(() => {
    fetchData();
  }, [projectId]);

  const fetchData = async () => {
    setLoading(true);
    const provs = listLLMProviders(projectId);
    const configs = listStageLLMConfigs(projectId);
    setProviders(provs as LLMProvider[]);
    setStageConfigs(configs as StageLLMConfig[]);
    setLoading(false);
  };

  const handlePresetChange = (preset: string) => {
    setSelectedPreset(preset);
    const found = PRESET_PROVIDERS.find(p => p.name === preset);
    if (found) {
      setNewName(found.name);
      setNewBaseUrl(found.base_url);
      setNewModels(found.models.join(', '));
    }
  };

  const handleAddProvider = async () => {
    if (!newName.trim() || !newBaseUrl.trim() || !newApiKey.trim()) return;
    setSaving(true);
    const models = newModels.split(',').map(m => m.trim()).filter(Boolean);
    try {
      addLLMProvider(projectId, {
        name: newName.trim(),
        provider_type: 'openai_compatible',
        base_url: newBaseUrl.trim(),
        api_key_encrypted: newApiKey.trim(),
        available_models: models,
      });
      toast({ title: 'Provider Added', description: `${newName} has been configured.` });
      setNewName(''); setNewBaseUrl(''); setNewApiKey(''); setNewModels(''); setSelectedPreset('');
      fetchData();
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'Failed to save provider.',
        variant: 'destructive',
      });
    }
    setSaving(false);
  };

  const handleDeleteProvider = async (id: string) => {
    deleteLLMProvider(projectId, id);
    fetchData();
  };

  const handleSetDefault = async (id: string) => {
    setDefaultLLMProvider(projectId, id);
    fetchData();
  };

  const handleStageConfig = async (stageIndex: number, role: 'primary' | 'validation', providerId: string, modelName: string, temperature?: number, maxTokens?: number) => {
    const oppositeRole = role === 'primary' ? 'validation' : 'primary';
    const oppositeConfig = stageConfigs.find(
      (config) =>
        config.stage_index === stageIndex &&
        config.role === oppositeRole &&
        config.provider_id === providerId &&
        config.model_name === modelName,
    );
    if (oppositeConfig) {
      toast({
        title: 'Model selection blocked',
        description: 'Primary and validation models for the same stage must be different.',
        variant: 'destructive',
      });
      return;
    }

    upsertStageLLMConfig(projectId, stageIndex, role, {
      provider_id: providerId,
      model_name: modelName,
      temperature,
      max_tokens: maxTokens,
    });
    fetchData();
  };

  const handleRemoveStageConfig = async (configId: string) => {
    removeStageLLMConfig(configId);
    fetchData();
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Registered Providers */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Server className="h-4 w-4" /> LLM Providers
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Register any OpenAI-compatible endpoint — cloud providers (OpenAI, Anthropic, Google, Azure, AWS) or local models (Ollama). API keys are stored in browser local storage for this project.
          </p>

          {/* Provider list */}
          {providers.length > 0 ? (
            <div className="space-y-2">
              {providers.map(p => (
                <div key={p.id} className="flex items-center justify-between p-3 rounded-md border bg-muted/30">
                  <div className="flex items-center gap-3">
                    <Bot className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{p.name}</span>
                        {p.is_default && <Badge variant="default" className="text-[10px]">Default</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono">{p.base_url}</div>
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {p.available_models.map(m => (
                          <Badge key={m} variant="outline" className="text-[10px]">{m}</Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!p.is_default && (
                      <Button size="sm" variant="ghost" onClick={() => handleSetDefault(p.id)}>
                        Set Default
                      </Button>
                    )}
                    <button onClick={() => handleDeleteProvider(p.id)}>
                      <X className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground italic">No providers configured. The built-in AI gateway will be used as fallback.</p>
          )}

          {/* Add provider form */}
          <div className="space-y-3 border rounded-md p-4 bg-muted/20">
            <div className="text-sm font-medium">Add Provider</div>
            <div>
              <Label className="text-xs">Quick Setup</Label>
              <Select value={selectedPreset} onValueChange={handlePresetChange}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select a provider preset..." /></SelectTrigger>
                <SelectContent>
                  {PRESET_PROVIDERS.map(p => (
                    <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Provider Name</Label>
                <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g., OpenAI Production" className="mt-1" />
              </div>
              <div>
                <Label className="text-xs">Base URL</Label>
                <Input value={newBaseUrl} onChange={e => setNewBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" className="mt-1" />
              </div>
            </div>
            <div>
              <Label className="text-xs">API Key</Label>
              <div className="flex gap-2 mt-1">
                <Input
                  type={showApiKey ? 'text' : 'password'}
                  value={newApiKey}
                  onChange={e => setNewApiKey(e.target.value)}
                  placeholder="sk-..."
                />
                <Button size="icon" variant="ghost" onClick={() => setShowApiKey(!showApiKey)} type="button">
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            <div>
              <Label className="text-xs">Available Models (comma-separated)</Label>
              <Input value={newModels} onChange={e => setNewModels(e.target.value)} placeholder="gpt-4o, gpt-4-turbo, gpt-3.5-turbo" className="mt-1" />
            </div>
            <Button size="sm" onClick={handleAddProvider} disabled={!newName.trim() || !newBaseUrl.trim() || !newApiKey.trim() || saving}>
              {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
              Add Provider
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Per-Stage LLM Assignment */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Zap className="h-4 w-4" /> Per-Stage LLM Assignment
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Assign a specific provider and model to each modernization stage. Both Primary (generation) and Validation roles can be configured independently. Unassigned stages use the default provider.
          </p>

          {providers.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">Add a provider above to configure per-stage assignments.</p>
          ) : (
            <div className="space-y-3">
              {STAGE_NAMES.map((stageName, i) => {
                const primaryConfig = stageConfigs.find(c => c.stage_index === i && c.role === 'primary');
                const validationConfig = stageConfigs.find(c => c.stage_index === i && c.role === 'validation');
                return (
                  <div key={i} className="border rounded-md p-3 space-y-2">
                    <div className="text-sm font-medium">{stageName}</div>
                    <div className="grid grid-cols-2 gap-3">
                      {/* Primary */}
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Primary (Generation)</Label>
                        <Select
                          value={primaryConfig ? `${primaryConfig.provider_id}::${primaryConfig.model_name}` : ''}
                          onValueChange={v => {
                            const [pid, model] = v.split('::');
                            handleStageConfig(i, 'primary', pid, model);
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Default" /></SelectTrigger>
                          <SelectContent>
                            {providers.flatMap(p =>
                              p.available_models.map(m => (
                                <SelectItem key={`${p.id}::${m}`} value={`${p.id}::${m}`}>
                                  <span className="flex items-center gap-1">
                                    <Badge variant="outline" className="text-[9px] px-1">{p.name}</Badge>
                                    {m}
                                  </span>
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        {primaryConfig && (
                          <button onClick={() => handleRemoveStageConfig(primaryConfig.id)} className="text-[10px] text-muted-foreground hover:text-destructive">
                            Reset to default
                          </button>
                        )}
                      </div>
                      {/* Validation */}
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Validation</Label>
                        <Select
                          value={validationConfig ? `${validationConfig.provider_id}::${validationConfig.model_name}` : ''}
                          onValueChange={v => {
                            const [pid, model] = v.split('::');
                            handleStageConfig(i, 'validation', pid, model);
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Default" /></SelectTrigger>
                          <SelectContent>
                            {providers.flatMap(p =>
                              p.available_models.map(m => (
                                <SelectItem key={`${p.id}::${m}`} value={`${p.id}::${m}`}>
                                  <span className="flex items-center gap-1">
                                    <Badge variant="outline" className="text-[9px] px-1">{p.name}</Badge>
                                    {m}
                                  </span>
                                </SelectItem>
                              ))
                            )}
                          </SelectContent>
                        </Select>
                        {validationConfig && (
                          <button onClick={() => handleRemoveStageConfig(validationConfig.id)} className="text-[10px] text-muted-foreground hover:text-destructive">
                            Reset to default
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default LLMProviderSettings;
