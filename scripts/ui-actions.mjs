export async function openAgentFromWorkspace(page, mobile) {
  if (mobile) await page.getByRole('button', { name: '工具', exact: true }).click()
  await page.getByRole('button', { name: mobile ? 'AI / MCP' : '日程 Agent · AI / MCP', exact: true }).click()
}
