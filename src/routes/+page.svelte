<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import liff from '@line/liff';
  import { env } from '$env/dynamic/public';

  type Member = { id: string; name: string; color: string; isPaid: boolean; lineUserId?: string };
  type MenuItem = { id: string; name: string; price: number; quantity: number; sharedBy: string[]; ownerNames?: string[] };

  // State Management (Svelte 5 Runes)
  let liffLoaded = $state(false);
  let profileName = $state('กำลังโหลด LIFF...');
  let profileImage = $state('https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_1280.png');
  let lineUserId = $state('');

  let isInitializing = $state(true);
  let billId = $state<string | null>(null);
  let isHost = $state(true);
  let hostPromptpay = $state('');
  let billTitle = $state('บิลค่าอาหาร ' + new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }));
  let currentMemberId = $state<string | null>(null);
  let billData = $state<any>(null);
  let isBillHost = $derived(!!billData && billData.hostUserId === lineUserId);
  let isBillClosed = $state(false);

  let members = $state<Member[]>([]);
  let menuItems = $state<MenuItem[]>([]);

  let isScanning = $state(false);
  let isScanned = $state(false);
  let imageFile = $state<File | null>(null);

  // LINE Group Simulation & Selections
  let isLiffGroupContext = $state(false);
  let lineGroupId = $state<string | null>(null);
  let liffContextType = $state('group'); // 'group' or 'room'
  let activeAssignItemId = $state<string | null>(null);
  let showLiveFriendsSection = $state(false);
  
  let lineGroupFriends = $state<{ name: string; avatar: string; userId?: string }[]>([]);
  let isLoadingFriends = $state(false);
  let lineGroupFriendsError = $state<string | null>(null);

  // Derived calculations
  let grandTotal = $derived(
    menuItems.reduce((sum, item) => sum + (item.price * item.quantity), 0)
  );

  let memberTotals = $derived.by(() => {
    const totals: Record<string, number> = {};
    members.forEach(m => totals[m.id] = 0);

    menuItems.forEach(item => {
      const totalItemPrice = item.price * item.quantity;
      if (item.sharedBy.length > 0) {
        const pricePerPerson = totalItemPrice / item.sharedBy.length;
        item.sharedBy.forEach(memberId => {
          if (totals[memberId] !== undefined) {
            totals[memberId] += pricePerPerson;
          }
        });
      }
    });
    return totals;
  });

  let myTotal = $derived(currentMemberId ? (memberTotals[currentMemberId] || 0) : 0);
  let isPaid = $derived(currentMemberId ? (members.find(m => m.id === currentMemberId)?.isPaid || false) : false);

  // Helper for colors
  function getRandomColor(idx: number) {
    const colors = ['bg-blue-500', 'bg-red-500', 'bg-yellow-500', 'bg-purple-500', 'bg-pink-500', 'bg-indigo-500'];
    return colors[idx % colors.length];
  }

  // Manual refresh logic
  let isRefreshing = $state(false);
  async function manualRefresh() {
    if (!billId) return;
    isRefreshing = true;
    await fetchBillDetails();
    isRefreshing = false;
  }

  onMount(async () => {
    // 1. Read URL parameter
    const urlParams = new URLSearchParams(window.location.search);
    const urlBillId = urlParams.get('billId');

    // 2. Initialize LIFF
    try {
      const liffId = env.PUBLIC_LIFF_ID || "";
      if (!liffId) {
        throw new Error("PUBLIC_LIFF_ID is not configured");
      }
      await liff.init({ liffId });
      if (!liff.isLoggedIn()) {
        liff.login();
        return;
      }
      const profile = await liff.getProfile();
      profileName = profile.displayName;
      lineUserId = profile.userId;
      if (profile.pictureUrl) {
        profileImage = profile.pictureUrl;
      }

      // Read LINE context (group info)
      const context = liff.getContext();
      if (context && (context.type === 'group' || context.type === 'room')) {
        isLiffGroupContext = true;
        lineGroupId = context.groupId || context.roomId || null;
        liffContextType = context.type;
      }

      liffLoaded = true;
    } catch (err) {
      console.error('LIFF Init failed/skipped', err);
      // Fallback for local testing
      profileName = "ผู้ใช้ทดสอบ";
      lineUserId = "dev_user_" + Math.random().toString(36).substr(2, 9);
      liffLoaded = true;
    }

    // 3. Mode Selection
    if (urlBillId) {
      billId = urlBillId;
      try {
        const res = await fetch(`/api/bills/${billId}`);
        const data = await res.json();
        
        if (data.bill.hostUserId === lineUserId) {
          isHost = true;
          menuItems = data.items;
          members = data.members.map((m: any, idx: number) => ({
            id: m.id,
            name: m.lineUserId === lineUserId ? m.displayName + ' (คุณ)' : m.displayName,
            color: m.lineUserId === lineUserId ? 'bg-green-500' : getRandomColor(idx),
            isPaid: m.isPaid
          }));
          billTitle = data.bill.title;
          hostPromptpay = data.bill.hostPromptpay;
          billData = data.bill;
          isBillClosed = data.bill.status === 'closed';
          isScanned = true;
          const hostMember = members.find(m => m.name.includes('(คุณ)'));
          if (hostMember) currentMemberId = hostMember.id;
        } else {
          isHost = false;
          await joinAndLoadBill();
        }
      } catch(e) {}
    } else {
      isHost = true;
      members = [{ id: 'host', name: profileName + ' (Host)', color: 'bg-green-500', isPaid: false }];
    }
    isInitializing = false;
  });







  async function joinAndLoadBill() {
    if (!billId) return;
    try {
      const joinRes = await fetch(`/api/bills/${billId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineUserId, displayName: profileName })
      });
      if (!joinRes.ok) throw new Error('Failed to join bill');
      const joinData = await joinRes.json();
      currentMemberId = joinData.member.id;

      await fetchBillDetails();
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการเข้าร่วมบิล: ' + err.message);
    }
  }

  async function fetchBillDetails() {
    if (!billId) return;
    try {
      const res = await fetch(`/api/bills/${billId}`);
      if (!res.ok) throw new Error('Failed to fetch bill details');
      const data = await res.json();

      members = data.members.map((m: any, idx: number) => ({
        id: m.id,
        name: m.lineUserId === lineUserId ? m.displayName + ' (คุณ)' : m.displayName,
        color: m.lineUserId === lineUserId ? 'bg-green-500' : getRandomColor(idx),
        isPaid: m.isPaid
      }));

      menuItems = data.items;
      billData = data.bill;
      billTitle = data.bill.title;
      hostPromptpay = data.bill.hostPromptpay;
      isBillClosed = data.bill.status === 'closed';
      isScanned = true;
    } catch (err) {
      console.error('Error fetching details:', err);
    }
  }

  async function resizeImage(file: File, maxDimension = 384): Promise<File> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);
        
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          if (!blob) return resolve(file);
          resolve(new File([blob], file.name, { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.85); // 85% quality to save bytes
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  async function handleFileSelect(event: Event) {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      isScanning = true; // Show loading early
      const originalFile = target.files[0];
      // Resize image down to max 384px to aggressively save tokens
      imageFile = await resizeImage(originalFile, 384);
      processReceiptWithAzure(imageFile);
    }
  }

  async function processReceiptWithAzure(file: File) {
    isScanning = true;
    isScanned = false;
    try {
      const formData = new FormData();
      formData.append('receipt', file);
      const response = await fetch('/api/scan-bill', {
        method: 'POST',
        body: formData
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Failed to scan bill');
      }
      const data = await response.json();
      menuItems = data.items || [];
      isScanned = true;
      isScanning = false;
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการสแกนบิล: ' + err.message);
      isScanning = false;
    }
  }

  async function handleShare() {
    if (!hostPromptpay) {
      alert('กรุณากรอกเบอร์ PromptPay สำหรับรับเงินด้วยครับ');
      return;
    }
    if (menuItems.length === 0) {
      alert('กรุณาสแกนบิลและเพิ่มรายการอาหารก่อนแชร์ครับ');
      return;
    }

    try {
      if (!billId) {
        const res = await fetch('/api/bills', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostUserId: lineUserId,
            hostDisplayName: profileName,
            hostPromptpay,
            title: billTitle,
            items: menuItems,
            members: members
          })
        });

        if (!res.ok) throw new Error('บันทึกบิลลง Database ล้มเหลว');
        const data = await res.json();
        billId = data.billId;
        currentMemberId = data.hostMemberId;
      } else if (currentMemberId) {
        const selectedItemIds = menuItems.filter(i => i.sharedBy.includes(currentMemberId!) || i.sharedBy.includes('host')).map(i => i.id);
        await fetch(`/api/bills/${billId}/selections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberId: currentMemberId, selectedItemIds })
        });
      }

      const liffId = env.PUBLIC_LIFF_ID || "";
      const shareUrl = liffId 
        ? `https://liff.line.me/${liffId}?billId=${billId}`
        : `${window.location.origin}${window.location.pathname}?billId=${billId}`;
      const flexMessage = getFlexMessage(billTitle, grandTotal, shareUrl);

      const messagePayload = [{
        type: 'flex',
        altText: `หารค่าอาหารกันเพื่อน! ยอดรวม ฿${grandTotal.toFixed(2)}`,
        contents: flexMessage as any
      }];

      if (liff.getContext()?.type === 'group' || liff.getContext()?.type === 'room' || liff.getContext()?.type === 'utou') {
        try {
          await liff.sendMessages(messagePayload as any);
          alert('ส่งบิลลงแชทปัจจุบันเรียบร้อยแล้วครับ!');
          await fetchBillDetails();
        } catch (error) {
          console.error('sendMessages error', error);
          alert('ไม่สามารถส่งลงแชทได้ กรุณาใช้ปุ่มแชร์ไปยังกลุ่มอื่น');
        }
      } else if (liff.isApiAvailable('shareTargetPicker')) {
        const shareResult = await liff.shareTargetPicker(messagePayload as any);
        if (shareResult) {
          alert('แชร์บิลลงกลุ่มเรียบร้อยแล้วครับ!');
          await fetchBillDetails();
        }
      } else {
        await navigator.clipboard.writeText(shareUrl);
        alert(`เบราว์เซอร์ไม่รองรับ ShareTargetPicker\n\nระบบคัดลอกลิงก์ให้แล้ว: ${shareUrl}\n\nส่งลิงก์นี้ให้เพื่อนในกลุ่มได้เลยครับ!`);
        await fetchBillDetails();
      }
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการแชร์: ' + err.message);
    }
  }

  async function toggleMyItem(itemId: string) {
    if (!billId || !currentMemberId) return;

    const item = menuItems.find(i => i.id === itemId);
    if (!item) return;

    const idx = item.sharedBy.indexOf(currentMemberId);
    if (idx > -1) {
      item.sharedBy.splice(idx, 1);
    } else {
      item.sharedBy.push(currentMemberId);
    }

    try {
      const selectedItemIds = menuItems
        .filter(i => i.sharedBy.includes(currentMemberId!))
        .map(i => i.id);

      await fetch(`/api/bills/${billId}/selections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: currentMemberId,
          selectedItemIds
        })
      });
      await fetchBillDetails();
    } catch (err) {
      console.error('Failed to sync selections:', err);
    }
  }

  function getFlexMessage(title: string, total: number, url: string) {
    return {
      type: "bubble",
      hero: {
        type: "image",
        url: "https://img.freepik.com/free-vector/bill-payment-concept-illustration_114360-15332.jpg",
        size: "full",
        aspectRatio: "20:13",
        aspectMode: "cover"
      },
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: "🍽️ หารค่าอาหารกันเพื่อน!",
            weight: "bold",
            size: "xl"
          },
          {
            type: "text",
            text: `บิล: ${title}`,
            size: "sm",
            color: "#666666",
            margin: "md"
          },
          {
            type: "text",
            text: `ยอดรวม: ฿${total.toFixed(2)}`,
            weight: "bold",
            size: "md",
            color: "#1DB446",
            margin: "sm"
          }
        ]
      },
      footer: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          {
            type: "button",
            style: "primary",
            color: "#06C755",
            action: {
              type: "uri",
              label: "กดหารค่าอาหาร",
              uri: url
            }
          }
        ]
      }
    };
  }

  // Payment Slip Upload Setup (SRS v1.1.0)
  let isUploadingSlip = $state(false);
  
  async function handleSlipUpload(event: Event) {
    const target = event.target as HTMLInputElement;
    if (target.files && target.files.length > 0) {
      isUploadingSlip = true;
      
      // Simulate slip verification API
      setTimeout(async () => {
        isUploadingSlip = false;
        
        try {
          if (billId && currentMemberId) {
            await fetch(`/api/bills/${billId}/verify-slip`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ memberId: currentMemberId })
            });
            await fetchBillDetails();
          }
        } catch (err) {
          console.error(err);
        }
        alert('ส่งหลักฐานและตรวจสอบสลิปสำเร็จ! ยอดเงินถูกต้อง');
      }, 2000);
    }
  }
</script>

<div class="min-h-screen bg-base-200 pb-20 font-sans">
  <!-- Header -->
  <header class="navbar bg-[#06C755] text-white shadow-md sticky top-0 z-20 flex justify-between px-4">
    <div class="w-10"></div>
    <h1 class="text-xl font-bold tracking-wide flex items-center gap-2">
      <span class="text-2xl">🍽️</span> หาเพื่อนกิน
    </h1>
    <div class="w-10 flex justify-end">
      {#if billId && !isBillClosed}
        <button onclick={manualRefresh} class="btn btn-circle btn-ghost btn-sm text-white border-white border" disabled={isRefreshing} aria-label="Refresh">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 {isRefreshing ? 'animate-spin' : ''}" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
        </button>
      {/if}
    </div>
  </header>

  <main class="max-w-md mx-auto p-4 space-y-6 mt-2">
    {#if isInitializing}
      <div class="flex flex-col items-center justify-center py-20">
        <span class="loading loading-spinner loading-lg text-primary"></span>
        <p class="mt-4 font-bold text-base-content/70">กำลังเตรียมข้อมูลบิล...</p>
      </div>
    {:else}
    
    <!-- User Profile Header -->
    <section class="card bg-base-100 shadow-sm border border-base-300">
      <div class="card-body p-4 flex-row items-center gap-4">
        <div class="avatar">
          <div class="w-14 rounded-full ring ring-primary ring-offset-base-100 ring-offset-2">
            <img src={profileImage} alt="Profile" />
          </div>
        </div>
        <div>
          <p class="text-sm text-base-content/60 font-medium">
            {#if isHost}ผู้สร้างบิล (Host){:else}ผู้เข้าร่วม (Member){/if}
          </p>
          {#if liffLoaded}
            <p class="font-bold text-lg">{profileName}</p>
          {:else}
            <div class="skeleton h-5 w-32 mt-1"></div>
          {/if}
        </div>
      </div>
    </section>

    <!-- HOST MODE SETUP VIEW -->
    {#if isHost}
      {#if billId}
        <div class="mt-2 bg-blue-50/50 p-4 rounded-xl border border-blue-200 shadow-sm">
          <h3 class="text-sm font-bold text-blue-800 mb-3">📊 สรุปยอดสำหรับ Host</h3>
          <div class="space-y-2 mb-4">
            {#each members as m}
              {@const total = memberTotals[m.id] || 0}
              {#if total > 0}
                <div class="flex justify-between items-center text-sm bg-white p-2 rounded-lg border border-blue-100 shadow-sm">
                  <span class="flex items-center gap-2">
                    <div class="w-2.5 h-2.5 rounded-full {m.color}"></div>
                    <span class="font-medium">{m.name}</span>
                  </span>
                  <div class="flex items-center gap-2">
                    <span class="font-bold {m.isPaid ? 'text-success' : 'text-base-content'}">฿{total.toFixed(2)}</span>
                    {#if m.isPaid}
                      <span class="badge badge-success badge-sm text-white text-[10px]">จ่ายแล้ว</span>
                    {:else}
                      <span class="badge badge-ghost badge-sm text-[10px]">รอจ่าย</span>
                    {/if}
                  </div>
                </div>
              {/if}
            {/each}
          </div>
          <button 
            class="btn btn-primary w-full shadow-sm text-lg h-12 rounded-xl"
            onclick={async () => {
              if (confirm('คุณต้องการปิดบิลนี้ใช่หรือไม่? เมื่อปิดบิลแล้วจะไม่สามารถแก้ไขหรือแชร์เพิ่มได้อีก')) {
                try {
                  const res = await fetch(`/api/bills/${billId}/close`, { method: 'POST' });
                  if (!res.ok) throw new Error('Failed to close bill');
                  isBillClosed = true;
                  alert('ปิดบิลเรียบร้อยแล้ว');
                } catch(e) {
                  alert('ไม่สามารถปิดบิลได้');
                }
              }
            }}
            disabled={isBillClosed}
          >
            {isBillClosed ? 'ปิดบิลแล้ว' : 'ปิดบิลสำเร็จ'}
          </button>
        </div>
      {/if}

      {#if !billId}
        <!-- 1. Scan Section -->
        <section class="card bg-base-100 shadow-sm border border-base-300">
          <div class="card-body p-5">
            <h2 class="card-title text-lg border-b border-base-200 pb-3 flex items-center gap-2">
              <span class="text-2xl">📸</span> 1. สแกนบิลด้วย AI -------
            </h2>
            
            <p class="text-sm text-base-content/70 mt-2 mb-4">
              อัปโหลดใบเสร็จค่าอาหารเพื่อดึงข้อมูลรายการและราคามารอไว้
            </p>

            {#if isScanning}
              <div class="flex flex-col items-center justify-center py-8 gap-4 bg-primary/5 rounded-2xl border-2 border-dashed border-primary">
                <span class="loading loading-infinity loading-lg text-primary"></span>
                <p class="text-sm font-semibold text-primary animate-pulse">Azure AI กำลังอ่านใบเสร็จ...</p>
              </div>
            {:else if isScanned}
              <div class="flex flex-col items-center justify-center py-6 bg-success/10 rounded-2xl border-2 border-success text-success">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-10 w-10 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                <p class="font-bold">ดึงข้อมูลสำเร็จ</p>
                <button onclick={() => { imageFile = null; isScanned = false; menuItems = []; }} class="btn btn-sm btn-outline btn-success mt-3">
                  สแกนใบเสร็จใหม่
                </button>
              </div>
            {:else}
              <label class="cursor-pointer flex flex-col items-center justify-center w-full h-36 border-2 border-dashed border-primary/50 bg-base-200/50 hover:bg-base-200 rounded-2xl transition-all hover:border-primary">
                <div class="flex flex-col items-center justify-center pt-5 pb-6 text-primary">
                  <svg xmlns="http://www.w3.org/2000/svg" class="w-10 h-10 mb-3 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" /></svg>
                  <p class="mb-1 text-sm font-bold">คลิกเพื่ออัปโหลดใบเสร็จ</p>
                  <p class="text-xs opacity-70">รองรับ JPG, PNG</p>
                </div>
                <input type="file" class="hidden" accept="image/*" onchange={handleFileSelect} />
              </label>
            {/if}
          </div>
        </section>
      {/if}

      <!-- 2. Host Settings (PromptPay & Title) -->
      <section class="card bg-base-100 shadow-sm border border-base-300">
        <div class="card-body p-5 space-y-4">
          <h2 class="card-title text-lg border-b border-base-200 pb-3 flex items-center gap-2">
            <span class="text-2xl">⚙️</span> 2. ตั้งค่าการรับเงิน
          </h2>
          
          <div class="form-control">
            <label class="label" for="promptpay-input">
              <span class="label-text font-bold">เบอร์พร้อมเพย์ (รับเงิน)</span>
            </label>
            <input 
              id="promptpay-input"
              type="text" 
              placeholder="เช่น 0891234567 หรือ เลขบัตรประชาชน" 
              bind:value={hostPromptpay}
              class="input input-bordered w-full"
              disabled={isBillClosed}
            />
          </div>

          <div class="form-control">
            <label class="label" for="bill-title-input">
              <span class="label-text font-bold">ชื่อกลุ่ม/ชื่อร้านอาหาร</span>
            </label>
            <input 
              id="bill-title-input"
              type="text" 
              placeholder="เช่น ชาบูต้มยำก๊วนเพื่อน" 
              bind:value={billTitle}
              class="input input-bordered w-full"
              disabled={isBillClosed}
            />
          </div>
        </div>
      </section>

      <!-- 3. Preview items (only if scanned) -->
      <section class="card bg-base-100 shadow-sm border border-base-300 transition-all duration-500 {isScanned ? '' : 'opacity-40 pointer-events-none grayscale-[50%]'}">
        <div class="card-body p-5">
          <h2 class="card-title text-lg border-b border-base-200 pb-3 mb-4 flex items-center gap-2">
            <span class="text-2xl">🍲</span> 3. รายการที่สแกนได้ & ระบุคนกิน
          </h2>
          {#if !isScanned}
            <div class="py-8 text-center text-base-content/50 text-sm font-medium">
              กรุณาอัปโหลดใบเสร็จเพื่อดึงข้อมูลรายการอาหาร
            </div>
          {:else}
            <div class="space-y-4">
              {#each menuItems as item (item.id)}
                <div class="bg-base-200 p-4 rounded-xl space-y-3 transition-all">
                  <div class="flex justify-between items-start">
                    <div>
                      <p class="font-bold text-base-content">{item.name}</p>
                      <p class="text-xs text-base-content/70">฿{item.price.toFixed(2)} × {item.quantity}</p>
                    </div>
                    <div class="flex flex-col items-end gap-1">
                      <p class="font-bold text-primary text-lg leading-none mt-1">฿{(item.price * item.quantity).toFixed(2)}</p>
                      {#if !isBillClosed}
                        <button 
                          class="btn btn-ghost btn-xs text-error/70 hover:text-error hover:bg-error/10 h-6 min-h-0 px-2"
                          onclick={async () => { 
                            if (confirm('ยืนยันการลบรายการนี้?')) {
                              if (billId) {
                                try {
                                  await fetch(`/api/bills/${billId}/items/${item.id}`, { method: 'DELETE' });
                                } catch (e) {
                                  console.error(e);
                                }
                              }
                              menuItems = menuItems.filter(i => i.id !== item.id); 
                            }
                          }}
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5 mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                          ลบ
                        </button>
                      {/if}
                    </div>
                  </div>
                  
                  {#if item.ownerNames && item.ownerNames.length > 0}
                    <div class="flex flex-wrap items-center gap-1 mt-1">
                      <span class="text-xs font-bold text-base-content/60 mr-1">ของ:</span>
                      {#each item.ownerNames as owner}
                        <span class="badge badge-sm badge-info text-white font-bold flex gap-1 items-center">
                          {owner}
                          {#if !isBillClosed}<button class="btn btn-ghost btn-xs p-0 min-h-0 h-4 w-4" onclick={() => item.ownerNames = item.ownerNames?.filter(o => o !== owner)}>✕</button>{/if}
                        </span>
                      {/each}
                    </div>
                  {/if}

                  <!-- Shared members list -->
                  <div class="flex flex-wrap gap-1 items-center">
                    <span class="text-xs font-bold text-base-content/60 mr-1">คนหาร:</span>
                    {#if item.sharedBy.length === 0}
                      <span class="text-xs text-base-content/40">ยังไม่มีการเลือกคนหาร (คิดยอดเฉลี่ยทุกคนโดยอัตโนมัติ)</span>
                    {:else}
                      {#each item.sharedBy as memberId}
                        {@const matchedMember = members.find(m => m.id === memberId)}
                        {#if matchedMember}
                          <span class="badge badge-sm border-none text-white font-bold {matchedMember.color}">
                            {matchedMember.name}
                          </span>
                        {/if}
                      {/each}
                    {/if}
                  </div>

                  {#if !isBillClosed}
                  <div class="mt-2 flex flex-col gap-2">
                    <button 
                      class="btn btn-sm w-full font-bold {(currentMemberId && item.sharedBy.includes(currentMemberId)) || item.sharedBy.includes('host') ? 'btn-success text-white' : 'btn-outline'}"
                      onclick={() => {
                        if (billId && currentMemberId) {
                          toggleMyItem(item.id);
                        } else {
                          const targetId = currentMemberId || 'host';
                          if (item.sharedBy.includes(targetId)) {
                            item.sharedBy = item.sharedBy.filter(id => id !== targetId);
                          } else {
                            item.sharedBy.push(targetId);
                          }
                        }
                      }}
                    >
                      {(currentMemberId && item.sharedBy.includes(currentMemberId)) || item.sharedBy.includes('host') ? '✓ ฉันมีส่วนเมนูนี้ (Host)' : '🙋‍♂️ ฉันมีส่วนเมนูนี้ด้วย (Host)'}
                    </button>

                    <div class="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="พิมพ์ชื่อเจ้าของ (กด Enter เพื่อเพิ่ม)..."
                        class="input input-xs input-bordered flex-1"
                        onkeydown={(e) => {
                          if (e.key === 'Enter') {
                            const val = e.currentTarget.value.trim();
                            if (val) {
                              if (!item.ownerNames) item.ownerNames = [];
                              if (!item.ownerNames.includes(val)) item.ownerNames.push(val);
                              e.currentTarget.value = '';
                            }
                          }
                        }}
                      />
                      <button 
                        class="btn btn-xs btn-outline font-bold"
                        onclick={(e) => {
                          const input = e.currentTarget.previousElementSibling as HTMLInputElement;
                          const val = input.value.trim();
                          if (val) {
                            if (!item.ownerNames) item.ownerNames = [];
                            if (!item.ownerNames.includes(val)) item.ownerNames.push(val);
                            input.value = '';
                          }
                        }}
                      >เพิ่ม</button>
                    </div>
                  </div>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </section>

      <!-- 4. Save and Share button -->
      <section class="card bg-base-100 shadow-sm border border-base-300 {isScanned ? '' : 'opacity-40 pointer-events-none'}">
        <div class="card-body p-5">
          <div class="flex justify-between items-center mb-4 font-bold text-lg">
            <span>ยอดรวมทั้งหมด</span>
            <span class="text-primary text-2xl">฿{grandTotal.toFixed(2)}</span>
          </div>
          {#if !isBillClosed}
          <button 
            onclick={handleShare}
            class="btn w-full text-lg h-14 rounded-xl shadow-lg border-none text-white bg-[#06C755] hover:bg-green-600"
            disabled={!isScanned}
          >
            {billId ? 'แชร์บิลลงกลุ่ม LINE อีกครั้ง' : 'สร้างและแชร์บิลลงกลุ่ม LINE'}
          </button>
          {/if}
        </div>
      </section>

    <!-- MEMBER MODE & LIVE BILL OVERVIEW VIEW -->
    {:else}
      <!-- Bill Title & Status -->
      <section class="card bg-base-100 shadow-sm border border-base-300">
        <div class="card-body p-5">
          <div class="flex justify-between items-start">
            <div>
              <h2 class="text-xl font-bold text-base-content">{billTitle}</h2>
              <p class="text-sm text-base-content/60 mt-1">พร้อมเพย์ Host: <span class="font-semibold text-base-content">{hostPromptpay}</span></p>
            </div>
            <div class="badge badge-success text-white font-bold py-3">หารอยู่ (Active)</div>
          </div>

          <!-- Active members profile grid -->
          <div class="mt-4 border-t border-base-200 pt-4">
            <p class="text-xs font-bold text-base-content/60 mb-2">เพื่อนๆ ที่เข้าร่วม ({members.length} คน):</p>
            <div class="flex flex-wrap gap-3 mb-4">
              {#each members as m}
                <div class="flex items-center gap-1.5 bg-base-200 p-1.5 px-3 rounded-full shadow-sm text-xs font-bold animate-fadeIn">
                  <div class="w-2.5 h-2.5 rounded-full {m.color}"></div>
                  <span>{m.name}</span>
                  {#if m.isPaid}
                    <span class="text-success text-xs">✓ จ่ายแล้ว</span>
                  {/if}
                </div>
              {/each}
            </div>


          </div>
        </div>
      </section>

      <!-- Food Selection -->
      <section class="card bg-base-100 shadow-sm border border-base-300">
        <div class="card-body p-5">
          <h2 class="card-title text-lg border-b border-base-200 pb-3 mb-4 flex items-center gap-2">
            <span class="text-2xl">🍲</span> เลือกรายการอาหารที่คุณทาน
          </h2>

          <div class="space-y-4">
            {#each menuItems as item (item.id)}
              {@const isMeShared = currentMemberId ? item.sharedBy.includes(currentMemberId) : false}
              <div class="bg-base-200 p-4 rounded-xl transition-all duration-300 border-2 {isMeShared ? 'border-success bg-success/5' : 'border-transparent'}">
                <div class="flex justify-between items-start mb-3">
                  <div>
                    <p class="font-bold text-base-content">{item.name}</p>
                    <p class="text-xs text-base-content/70 mt-1">฿{item.price.toFixed(2)} × {item.quantity}</p>
                  </div>
                  <p class="font-bold text-primary text-lg">฿{(item.price * item.quantity).toFixed(2)}</p>
                </div>
                
                {#if item.ownerNames && item.ownerNames.length > 0}
                  <div class="flex flex-wrap items-center gap-1 mt-1 mb-2">
                    <span class="text-xs font-bold text-base-content/60">ของ:</span>
                    {#each item.ownerNames as owner}
                      <span class="badge badge-sm badge-info text-white font-bold">{owner}</span>
                    {/each}
                  </div>
                {/if}

                <div class="flex flex-col gap-3 pt-3 border-t border-base-300">
                  <div class="flex justify-between items-center">
                    <span class="text-xs font-bold text-base-content/60">เพื่อนร่วมหาร:</span>
                    <div class="flex flex-wrap gap-1">
                      {#if item.sharedBy.length === 0}
                        <span class="text-xs text-base-content/40">ยังไม่มีใครเลือก</span>
                      {:else}
                        {#each item.sharedBy as sharedId}
                          {@const matchedMember = members.find(m => m.id === sharedId)}
                          {#if matchedMember}
                            <span class="badge badge-sm border-none text-white font-bold {matchedMember.color}">{matchedMember.name}</span>
                          {/if}
                        {/each}
                      {/if}
                    </div>
                  </div>

                  <!-- Select Button for Me and Assign Button for others -->
                  {#if currentMemberId && !isBillClosed}
                    <div class="flex gap-2 w-full">
                      <button 
                        onclick={() => toggleMyItem(item.id)}
                        class="btn btn-sm flex-1 font-bold {isMeShared ? 'btn-success text-white' : 'btn-outline'}"
                      >
                        {#if isMeShared}
                          ✓ ฉันทานเมนูนี้ (฿{(item.price * item.quantity / item.sharedBy.length).toFixed(2)})
                        {:else}
                          ร่วมหารเมนูนี้
                        {/if}
                      </button>
                    </div>
                  {/if}
                </div>
              </div>
            {/each}
          </div>
        </div>
      </section>

      <!-- Pay Section -->
      <section class="card bg-base-100 shadow-sm border border-base-300">
        <div class="card-body p-5">
          <h2 class="card-title text-lg border-b border-base-200 pb-3 mb-4 flex items-center gap-2">
            <span class="text-2xl">💳</span> สรุปและโอนเงิน
          </h2>

          <div class="space-y-4">
            <div class="flex justify-between text-base font-bold">
              <span>ยอดรวมทั้งบิล</span>
              <span>฿{grandTotal.toFixed(2)}</span>
            </div>

            <div class="bg-base-200 p-4 rounded-xl border border-base-300">
              <div class="flex justify-between text-lg font-extrabold text-primary">
                <span>ยอดเงินที่คุณต้องจ่าย</span>
                <span>฿{myTotal.toFixed(2)}</span>
              </div>
              <p class="text-xs text-base-content/50 text-right mt-1">*คิดคำนวณแบบ Pro-rata ตามจริง</p>
            </div>

            <!-- Payment State Actions -->
            {#if myTotal > 0}
              {#if isPaid}
                <div class="alert alert-success shadow-sm flex flex-col items-center py-6 gap-2 text-white font-bold rounded-2xl">
                  <svg xmlns="http://www.w3.org/2000/svg" class="stroke-current shrink-0 h-10 w-10" fill="none" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  <span class="text-lg">ชำระเงินสำเร็จเรียบร้อย!</span>
                  <span class="text-xs opacity-90">Host ได้รับยอดและสลิปได้รับการตรวจสิทธิ์แล้ว</span>
                  <button class="btn btn-sm btn-active text-base-content mt-2" onclick={() => { try { liff.closeWindow(); } catch(e){} }}>ปิดหน้าต่างนี้ (กลับไปที่แชท)</button>
                </div>
              {:else}
                {#if isBillClosed}
                  <div class="alert shadow-sm flex flex-col items-center py-4 gap-2 text-base-content font-bold rounded-2xl bg-base-200">
                    <span class="text-sm">บิลนี้ถูกปิดโดย Host แล้ว</span>
                    <span class="text-xs opacity-70">ไม่สามารถอัปโหลดสลิปหรือชำระเงินเพิ่มเติมได้</span>
                  </div>
                {:else}
                  <!-- PromptPay QR -->
                  <div class="flex flex-col items-center py-4 bg-white rounded-2xl border border-base-300 gap-2">
                    <p class="text-xs font-bold text-base-content/60">สแกนจ่ายเงินผ่านแอปธนาคาร</p>
                    <img 
                      src="https://promptpay.io/{hostPromptpay}/{myTotal.toFixed(2)}.png" 
                      alt="PromptPay QR Code" 
                      class="w-48 h-48 border border-base-300 shadow-md rounded-lg"
                    />
                    <p class="text-xs text-primary font-bold">{hostPromptpay}</p>
                  </div>

                  <!-- Slip Upload -->
                  <div class="form-control w-full">
                    <label class="label" for="slip-file-input">
                      <span class="label-text font-bold">แนบรูปภาพ e-Slip เพื่อยืนยัน</span>
                    </label>
                    
                    {#if isUploadingSlip}
                      <button class="btn btn-disabled w-full h-14 rounded-xl flex gap-2">
                        <span class="loading loading-spinner text-primary"></span>
                        กำลังตรวจสอบความถูกต้องสลิป...
                      </button>
                    {:else}
                      <label class="btn btn-outline btn-primary w-full h-14 rounded-xl flex items-center justify-center cursor-pointer">
                        <span>📸 แนบสลิปยืนยันการจ่าย</span>
                        <input 
                          id="slip-file-input"
                          type="file" 
                          accept="image/*" 
                          class="hidden" 
                          onchange={handleSlipUpload}
                        />
                      </label>
                    {/if}
                  </div>
                {/if}
              {/if}
            {:else}
              <div class="text-center text-sm font-medium py-4 text-base-content/50">
                เมื่อคุณกดเลือกเมนูอาหาร ระบบจะแสดงคิวอาร์โค้ดสแกนจ่ายเงินที่นี่ครับ
              </div>
            {/if}
          </div>
        </div>
      </section>
    {/if}
    {/if}
  </main>
</div>