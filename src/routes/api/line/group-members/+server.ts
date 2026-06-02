import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';

export const GET: RequestHandler = async ({ url }) => {
  try {
    const groupId = url.searchParams.get('groupId');
    const contextType = url.searchParams.get('type') || 'group'; // 'group' or 'room'

    if (!groupId) {
      return json({ error: 'groupId is required' }, { status: 400 });
    }

    if (groupId === 'mock_group_id') {
      console.warn('Received mock_group_id. Returning simulated LINE group members.');
      return json({
        isMock: true,
        error: 'ไม่ได้เปิดแอปผ่านกลุ่ม LINE (หรือไม่ได้ใช้ LIFF URL)',
        members: [
          { name: 'สมชาย สายเปย์', userId: 'mock_line_user_1', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศรี มีทรัพย์', userId: 'mock_line_user_2', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=face' }
        ]
      });
    }

    const token = env.LINE_CHANNEL_ACCESS_TOKEN;
    const isPlaceholder = !token || token.startsWith('YOUR_LINE_MESSAGING_API_TOKEN_HERE') || token === '';

    if (isPlaceholder) {
      console.warn('LINE_CHANNEL_ACCESS_TOKEN is not configured or is placeholder. Returning simulated LINE group members.');
      return json({
        isMock: true,
        members: [
          { name: 'สมชาย สายเปย์', userId: 'mock_line_user_1', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศรี มีทรัพย์', userId: 'mock_line_user_2', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศักดิ์ รักกิน', userId: 'mock_line_user_3', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมจิต สายแดก', userId: 'mock_line_user_4', avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=100&h=100&fit=crop&crop=face' },
          { name: 'น้องก้อย ซอยแปด', userId: 'mock_line_user_5', avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&h=100&fit=crop&crop=face' },
          { name: 'พี่อ๊อฟ ดับเบิ้ลเอ็กซ์', userId: 'mock_line_user_6', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&h=100&fit=crop&crop=face' }
        ]
      });
    }

    // Call LINE API to get group member IDs
    const endpointType = contextType === 'room' ? 'room' : 'group';
    const idsResponse = await fetch(`https://api.line.me/v2/bot/${endpointType}/${groupId}/members/ids`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    if (!idsResponse.ok) {
      const errText = await idsResponse.text();
      let errorMsg = 'Failed to fetch LINE group members';
      try {
        const errJson = JSON.parse(errText);
        errorMsg = errJson.message || errorMsg;
      } catch (_) {
        errorMsg = errText || errorMsg;
      }
      
      console.warn(`LINE API returned error: ${errorMsg}. Returning mock data with error details.`);
      return json({
        isMock: true,
        error: errorMsg,
        members: [
          { name: 'สมชาย สายเปย์', userId: 'mock_line_user_1', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศรี มีทรัพย์', userId: 'mock_line_user_2', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศักดิ์ รักกิน', userId: 'mock_line_user_3', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมจิต สายแดก', userId: 'mock_line_user_4', avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=100&h=100&fit=crop&crop=face' },
          { name: 'น้องก้อย ซอยแปด', userId: 'mock_line_user_5', avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&h=100&fit=crop&crop=face' },
          { name: 'พี่อ๊อฟ ดับเบิ้ลเอ็กซ์', userId: 'mock_line_user_6', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&h=100&fit=crop&crop=face' }
        ]
      });
    }

    const { memberIds } = await idsResponse.json();
    const fetchedMembers = [];

    if (!memberIds || memberIds.length === 0) {
      console.warn('memberIds is empty. Users might not have added the bot as a friend.');
      return json({
        isMock: true,
        error: 'บอทไม่เห็นสมาชิกคนอื่น (เพื่อนในกลุ่มต้องแอดบอทเป็นเพื่อนก่อน)',
        members: [
          { name: 'สมชาย สายเปย์', userId: 'mock_line_user_1', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop&crop=face' },
          { name: 'สมศรี มีทรัพย์', userId: 'mock_line_user_2', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=face' }
        ]
      });
    }

    // Fetch details for first 10 members to avoid rate limits / long response times
    const idsToFetch = memberIds.slice(0, 10);
    for (const userId of idsToFetch) {
      try {
        const profileResponse = await fetch(`https://api.line.me/v2/bot/${endpointType}/${groupId}/member/${userId}`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });
        
        if (profileResponse.ok) {
          const profile = await profileResponse.json();
          fetchedMembers.push({
            name: profile.displayName,
            userId: profile.userId,
            avatar: profile.pictureUrl || 'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_1280.png'
          });
        } else {
          const errText = await profileResponse.text();
          console.error(`Failed to fetch profile for user ${userId}:`, errText);
          fetchedMembers.push({
            name: 'Unknown ' + userId.substring(0, 5),
            userId: userId,
            avatar: 'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_1280.png'
          });
        }
      } catch (err) {
        console.error(`Failed to fetch profile for user ${userId}`, err);
      }
    }

    return json({
      isMock: false,
      members: fetchedMembers
    });

  } catch (error: any) {
    console.error('Error fetching LINE group members:', error);
    return json({
      isMock: true,
      error: error.message || 'Failed to fetch group members',
      members: [
        { name: 'สมชาย สายเปย์', userId: 'mock_line_user_1', avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&h=100&fit=crop&crop=face' },
        { name: 'สมศรี มีทรัพย์', userId: 'mock_line_user_2', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100&h=100&fit=crop&crop=face' },
        { name: 'สมศักดิ์ รักกิน', userId: 'mock_line_user_3', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&h=100&fit=crop&crop=face' },
        { name: 'สมจิต สายแดก', userId: 'mock_line_user_4', avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=100&h=100&fit=crop&crop=face' },
        { name: 'น้องก้อย ซอยแปด', userId: 'mock_line_user_5', avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=100&h=100&fit=crop&crop=face' },
        { name: 'พี่อ๊อฟ ดับเบิ้ลเอ็กซ์', userId: 'mock_line_user_6', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&h=100&fit=crop&crop=face' }
      ]
    });
  }
};
