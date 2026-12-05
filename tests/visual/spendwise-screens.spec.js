import { test, expect } from '@playwright/test';
const categories=['Food & Dining','Groceries','Transport','Shopping','Bills & Utilities','Entertainment','Health','Travel','Education','Other'];
const merchants=['Swiggy','BigBasket','Uber','Amazon','BESCOM','Netflix','Apollo Pharmacy','IRCTC','School Fees','UPI Transfer'];
const transactions=Array.from({length:320},(_,i)=>{const date=new Date(2026,i%12,(i%27)+1);return {id:'demo-tx-'+(i+1),date:date.toISOString().slice(0,10),description:'Paid to '+merchants[i%merchants.length]+' · '+(i+1),payee:merchants[i%merchants.length],category:categories[i%categories.length],subcategory:'',amount:[149,280,499,850,1299,2450,3200,550][i%8]+(i%5)*17,type:i%13===0?'income':'expense',source:'Visual QA sample'};});
const ids=transactions.slice(0,8).map(t=>t.id);
const demoData={schemaVersion:1,transactions,rules:{swiggy:'Food & Dining',uber:'Transport'},categories,subcategories:{Groceries:['Vegetables','Milk','Household']},categoryMappings:[{id:'map-1',matchText:'swiggy',category:'Food & Dining',active:true},{id:'map-2',matchText:'uber',category:'Transport',active:true}],expenseGroups:[{id:'group-trip',name:'Goa weekend',category:'Travel',description:'Shared travel and stay expenses',createdAt:'2026-10-12T10:00:00Z',transactionIds:ids.slice(0,4)},{id:'group-tickets',name:'Concert tickets',category:'Entertainment',description:'Tickets purchased for friends',createdAt:'2026-10-20T10:00:00Z',transactionIds:ids.slice(4,6)},{id:'group-family',name:'Family dinner',category:'Food & Dining',description:'Dinner split with family',createdAt:'2026-11-01T10:00:00Z',transactionIds:ids.slice(6,8)}],assetAdvances:[{id:'adv-1',name:'Plot in Patna',assetType:'Land',location:'Patna',seller:'R. Singh',expectedValue:1500000,expectedDate:'2027-03-01',status:'In progress',transactionIds:['demo-tx-21','demo-tx-22']}]};

test.beforeEach(async ({page})=>{
  await page.route('**/api/data',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({user:{id:'u1',email:'demo@example.com',login:'Demo User',name:'Demo User',aiEnabled:true,isAdmin:false},data:demoData})}));
  await page.route('**/api/insights',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({insight:'Food and travel are your largest variable expense categories.'})}));
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Overview',level:1})).toBeVisible();
});

// [sidebar label, page heading, screenshot name]
const screens=[['Overview','Overview','dashboard'],['Transactions','Transactions','transactions'],['Groups','Groups','groups'],['Advances','Advances','advances'],['Needs review','Needs review','mapping'],['Ask AI','Ask AI','agent'],['Import CSV','Import CSV','import'],['Categories & rules','Categories & rules','categories']];

test('capture every desktop screen with dummy data',async ({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  for(const [nav,heading,name] of screens){
    await page.locator('.sw-sidebar').getByRole('button',{name:new RegExp('^'+nav.replace('&','\\&'))}).click();
    await expect(page.getByRole('heading',{name:heading,level:1})).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({path:'artifacts/screenshots/desktop-'+name+'.png',fullPage:true});
  }
});

test('capture every mobile screen and check horizontal overflow',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  const nav=page.locator('.sw-bottom-nav');
  for(const [nav_,heading,name] of screens){
    const tab={dashboard:'Home',transactions:'Activity',groups:'Groups'}[name];
    if(tab)await nav.getByRole('button',{name:tab}).click();
    else{await nav.getByRole('button',{name:'More'}).click();await page.locator('.sw-more-sheet').getByRole('button',{name:new RegExp('^'+nav_.replace('&','\\&'))}).click();}
    await expect(page.getByRole('heading',{name:heading,level:1})).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({path:'artifacts/screenshots/mobile-'+name+'.png',fullPage:true});
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth);
    expect(overflow,'Horizontal overflow on '+name).toBeFalsy();
  }
});

test('overview bars are chronological and a month can be inspected',async ({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  const bars=page.getByRole('group',{name:'Monthly spending'}).getByRole('button');
  const labels=await bars.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label').split(':')[0]));
  const times=labels.map(l=>new Date('1 '+l).getTime());
  expect([...times].sort((a,b)=>a-b)).toEqual(times);
  await bars.first().click();
  await expect(page.locator('.sw-chart-note')).toContainText(labels[0]);
});

test('transaction filters and table columns are interactive',async ({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('.sw-sidebar').getByRole('button',{name:'Transactions'}).click();
  await page.getByRole('searchbox',{name:'Search transactions'}).fill('Swiggy');
  await expect(page.locator('.sw-list .sw-row').first()).toContainText('Swiggy');
  await page.getByRole('button',{name:'More filters'}).click();
  await expect(page.getByLabel('Minimum amount (₹)')).toBeVisible();
  await page.getByRole('button',{name:'Table'}).click();
  await page.getByRole('button',{name:'Columns'}).click();
  await expect(page.locator('.sw-columns-menu')).toBeVisible();
  await page.getByRole('button',{name:'Hide all'}).click();
  await expect(page.locator('.column-picker-option input').first()).not.toBeChecked();
  await page.getByRole('button',{name:'Show all'}).click();
  await expect(page.locator('.column-picker-option input').first()).toBeChecked();
  await page.screenshot({path:'artifacts/screenshots/transactions-controls.png',fullPage:true});
});

test('mobile bottom navigation leaves the final page content reachable',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.locator('.sw-bottom-nav').getByRole('button',{name:'Groups'}).click();
  const footer=page.locator('.sw-footer');
  await footer.scrollIntoViewIfNeeded();
  const geometry=await page.evaluate(()=>{const f=document.querySelector('.sw-footer').getBoundingClientRect();const n=document.querySelector('.sw-bottom-nav').getBoundingClientRect();return {footerBottom:f.bottom,navTop:n.top};});
  expect(geometry.footerBottom,'Footer should be above the fixed bottom navigation').toBeLessThanOrEqual(geometry.navTop);
});

test('overview filter narrows the summary and can be cleared from its chip',async ({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('group',{name:'Overview period'}).getByRole('button',{name:'All'}).click();
  const spent=page.locator('.sw-stat.is-hero strong');
  const before=await spent.innerText();
  await page.getByRole('button',{name:/^Filter/}).click();
  await page.getByRole('dialog').getByLabel('Category').selectOption('Travel');
  await page.getByRole('button',{name:'Show results'}).click();
  await expect(page.getByRole('button',{name:/^Filter · 1/})).toBeVisible();
  await expect(spent).not.toHaveText(before);
  await expect(page.locator('.sw-bar-list .sw-bar-row')).toHaveCount(1);
  await page.screenshot({path:'artifacts/screenshots/desktop-dashboard-filtered.png',fullPage:true});
  await page.getByRole('button',{name:'Remove filter Travel'}).click();
  await expect(spent).toHaveText(before);
});
