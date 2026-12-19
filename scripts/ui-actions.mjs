export async function openAgentFromWorkspace(page, mobile) {
  if (mobile) await page.getByRole('button', { name: '工具', exact: true }).click()
  await page.getByRole('button', { name: '日程 Agent · AI / MCP', exact: true }).click()
}

export async function openNewAgentSettings(page) {
  await page.getByRole('button', { name: '连接 AI 模型', exact: true }).click()
  await page.getByRole('region', { name: 'API 配置', exact: true }).waitFor()
}
