declare module 'claude-code' {
  interface PluginState {
    /**
     * filter: which rows the pane shows, `all`, `on` or `off`. order: every row id in the order of the last sort, empty asks for a new sort.
     * scope: the tab of the pane, `global` or `folder`. shown: the row ids the last sort kept under the filter.
     * reload: the element ids pressed since the last reload. restart: the MCP element ids pressed since the last restart.
     * servers: each MCP server that connected in this session, to its provider label.
     */
    'context-manager': { filter: 'all' | 'on' | 'off'; order: string[]; reload: string[]; restart: string[]; scope: 'global' | 'folder'; servers: Record<string, string>; shown: string[] }
  }
}
