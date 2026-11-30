import type {AppLanguage} from '../types';

export interface AppStrings {
  nav: {
    home: string;
    friends: string;
    messages: string;
    notifications: string;
    menu: string;
    settings: string;
    signOut: string;
    darkMode: string;
    lightMode: string;
    search: string;
  };
  settings: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    backToMenu: string;
    savedToDb: string;
    categories: {
      account: string;
      accountDesc: string;
      security: string;
      securityDesc: string;
      privacy: string;
      privacyDesc: string;
      notifications: string;
      notificationsDesc: string;
      appearance: string;
      appearanceDesc: string;
      support: string;
      supportDesc: string;
    };
    account: {
      editProfileTitle: string;
      editProfileDesc: string;
      profilePhoto: string;
      uploadPhoto: string;
      fullName: string;
      username: string;
      usernameHint: string;
      bio: string;
      work: string;
      location: string;
      saveProfile: string;
      saving: string;
      accountInfoTitle: string;
      accountInfoDesc: string;
      emailLabel: string;
      phoneLabel: string;
      dobLabel: string;
      saveAccountInfo: string;
      memberSince: string;
    };
    security: {
      changePasswordTitle: string;
      changePasswordDesc: string;
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
      updatePassword: string;
      loginActivityTitle: string;
      loginActivityDesc: string;
      thisDevice: string;
      logOutSession: string;
      logOutOthers: string;
      noSessions: string;
      activeNow: string;
      signedOut: string;
    };
    privacy: {
      title: string;
      desc: string;
      profilePrivacy: string;
      profilePrivacyDesc: string;
      postPrivacy: string;
      postPrivacyDesc: string;
      whoCanMessage: string;
      whoCanMessageDesc: string;
      whoCanCall: string;
      whoCanCallDesc: string;
      onlineStatus: string;
      onlineStatusDesc: string;
      blockedPeople: string;
      blockedPeopleDesc: string;
      noBlocked: string;
      unblock: string;
      options: {
        public: string;
        friends: string;
        private: string;
        only_me: string;
        everyone: string;
        nobody: string;
      };
    };
    notifications: {
      title: string;
      desc: string;
      like: string;
      likeDesc: string;
      comment: string;
      commentDesc: string;
      follow: string;
      followDesc: string;
      message: string;
      messageDesc: string;
      call: string;
      callDesc: string;
    };
    appearance: {
      title: string;
      desc: string;
      themeTitle: string;
      themeDesc: string;
      lightLabel: string;
      lightDesc: string;
      darkLabel: string;
      darkDesc: string;
      languageTitle: string;
      languageDesc: string;
      english: string;
      bangla: string;
    };
    support: {
      helpCenterTitle: string;
      helpCenterDesc: string;
      reportTitle: string;
      reportDesc: string;
      categoryLabel: string;
      subjectLabel: string;
      detailsLabel: string;
      submitReport: string;
      myReportsTitle: string;
      noReports: string;
      sessionTitle: string;
      logoutBtn: string;
      logoutDesc: string;
      deleteTitle: string;
      deleteDesc: string;
      deleteBtn: string;
      deleteModalTitle: string;
      deleteModalWarning: string;
      deleteTypePrompt: string;
      cancel: string;
      confirmDelete: string;
    };
  };
}

const EN_STRINGS: AppStrings = {
  nav: {
    home: 'Home',
    friends: 'Friends',
    messages: 'Messages',
    notifications: 'Notifications',
    menu: 'Menu',
    settings: 'Settings & Privacy',
    signOut: 'Sign Out',
    darkMode: 'Dark Mode',
    lightMode: 'Light Mode',
    search: 'Search...',
  },
  settings: {
    title: 'Settings & Privacy',
    subtitle: 'Manage your account, security, privacy, notifications, and display preferences',
    searchPlaceholder: 'Search settings (e.g. password, dark mode, privacy, Bangla)...',
    backToMenu: 'Menu',
    savedToDb: 'Saved to database',
    categories: {
      account: 'Account',
      accountDesc: 'Edit profile, photo, username, bio, and contact info',
      security: 'Security',
      securityDesc: 'Change password and review active login sessions',
      privacy: 'Privacy',
      privacyDesc: 'Profile, posts, messaging, calls, and blocked accounts',
      notifications: 'Notifications',
      notificationsDesc: 'Choose alerts for likes, comments, follows, messages, and calls',
      appearance: 'Appearance',
      appearanceDesc: 'Dark or light theme and Bangla / English language',
      support: 'Support & Account Actions',
      supportDesc: 'Help Center, report a problem, log out, or delete account',
    },
    account: {
      editProfileTitle: 'Edit Profile',
      editProfileDesc: 'Updates sync permanently to Cloud Firestore and refresh across your profile and posts.',
      profilePhoto: 'Profile Photo',
      uploadPhoto: 'Change Photo',
      fullName: 'Full Name',
      username: 'Username',
      usernameHint: 'Letters, numbers, underscores, or dots (3–30 characters)',
      bio: 'Bio',
      work: 'Work / Role',
      location: 'Location',
      saveProfile: 'Save Profile',
      saving: 'Saving...',
      accountInfoTitle: 'Account Info',
      accountInfoDesc: 'Private contact details stored securely under your account.',
      emailLabel: 'Email Address',
      phoneLabel: 'Phone Number',
      dobLabel: 'Date of Birth',
      saveAccountInfo: 'Save Account Info',
      memberSince: 'Member since',
    },
    security: {
      changePasswordTitle: 'Change Password',
      changePasswordDesc: 'Verify your current password before saving a new password to your account.',
      currentPassword: 'Current Password',
      newPassword: 'New Password',
      confirmPassword: 'Confirm New Password',
      updatePassword: 'Update Password',
      loginActivityTitle: 'Login Activity',
      loginActivityDesc: 'Devices and browsers where your account has signed in.',
      thisDevice: 'This device',
      logOutSession: 'Log out',
      logOutOthers: 'Log out all other devices',
      noSessions: 'No login sessions recorded yet.',
      activeNow: 'Active',
      signedOut: 'Signed out',
    },
    privacy: {
      title: 'Privacy Controls',
      desc: 'Control who can see your profile, view your posts, send messages, or call you. Applied immediately.',
      profilePrivacy: 'Profile Privacy',
      profilePrivacyDesc: 'Choose who can view your bio, details, and profile timeline.',
      postPrivacy: 'Default Post Privacy',
      postPrivacyDesc: 'Audience applied to your new posts by default (can also be changed per post).',
      whoCanMessage: 'Who can message me',
      whoCanMessageDesc: 'Restrict direct messages from people outside your chosen audience.',
      whoCanCall: 'Who can call me',
      whoCanCallDesc: 'Choose who can place live audio or video calls to you.',
      onlineStatus: 'Show Active Status',
      onlineStatusDesc: 'Let friends and contacts see when you are online right now.',
      blockedPeople: 'Blocked Accounts',
      blockedPeopleDesc: 'Blocked users cannot see your profile, posts, or contact you.',
      noBlocked: 'You have not blocked anyone.',
      unblock: 'Unblock',
      options: {
        public: 'Public',
        friends: 'Friends',
        private: 'Private',
        only_me: 'Only Me',
        everyone: 'Everyone',
        nobody: 'Nobody',
      },
    },
    notifications: {
      title: 'Notification Preferences',
      desc: 'Turn each notification type on or off. Changes take effect immediately across alerts and badges.',
      like: 'Likes & Reactions',
      likeDesc: 'When someone reacts to your posts or stories',
      comment: 'Comments & Replies',
      commentDesc: 'When someone comments on your posts or replies to you',
      follow: 'Follows & Friend Requests',
      followDesc: 'When someone follows you or sends a friend request',
      message: 'Messages',
      messageDesc: 'When you receive direct message alerts',
      call: 'Incoming Calls',
      callDesc: 'Show incoming audio and video call alerts and rings',
    },
    appearance: {
      title: 'Appearance & Language',
      desc: 'Personalize your theme and preferred interface language. Synced across restarts.',
      themeTitle: 'Theme Mode',
      themeDesc: 'Switch the entire app between Light and Dark mode instantly.',
      lightLabel: 'Light Mode',
      lightDesc: 'Bright, crisp daylight interface',
      darkLabel: 'Dark Mode',
      darkDesc: 'Low-glare dark workspace for night use',
      languageTitle: 'Language / ভাষা',
      languageDesc: 'Choose English or বাংলা for navigation and settings.',
      english: 'English',
      bangla: 'বাংলা (Bangla)',
    },
    support: {
      helpCenterTitle: 'Help Center',
      helpCenterDesc: 'Answers to common questions about your account, privacy, and safety.',
      reportTitle: 'Report a Problem',
      reportDesc: 'Submit a bug report or feedback directly to our database.',
      categoryLabel: 'Category',
      subjectLabel: 'Subject',
      detailsLabel: 'Describe the issue',
      submitReport: 'Submit Report',
      myReportsTitle: 'Your Submitted Reports',
      noReports: 'You have not submitted any problem reports yet.',
      sessionTitle: 'Account Actions',
      logoutBtn: 'Log Out',
      logoutDesc: 'Sign out of your account on this browser.',
      deleteTitle: 'Delete Account Permanently',
      deleteDesc: 'Permanently delete your profile, posts, stories, settings, and login credentials from our database. This cannot be undone.',
      deleteBtn: 'Delete Account',
      deleteModalTitle: 'Delete your account permanently?',
      deleteModalWarning: 'All of your profile data, posts, stories, saved items, settings, and account login will be permanently removed from the database.',
      deleteTypePrompt: 'Type DELETE below to confirm',
      cancel: 'Cancel',
      confirmDelete: 'Permanently Delete Account',
    },
  },
};

const BN_STRINGS: AppStrings = {
  nav: {
    home: 'হোম',
    friends: 'বন্ধু',
    messages: 'মেসেজ',
    notifications: 'নোটিফিকেশন',
    menu: 'মেনু',
    settings: 'সেটিংস ও প্রাইভেসি',
    signOut: 'লগ আউট',
    darkMode: 'ডার্ক মোড',
    lightMode: 'লাইট মোড',
    search: 'খুঁজুন...',
  },
  settings: {
    title: 'সেটিংস ও প্রাইভেসি',
    subtitle: 'আপনার অ্যাকাউন্ট, সিকিউরিটি, প্রাইভেসি, নোটিফিকেশন এবং থিম পরিচালনা করুন',
    searchPlaceholder: 'সেটিংস খুঁজুন (যেমন: পাসওয়ার্ড, ডার্ক মোড, প্রাইভেসি)...',
    backToMenu: 'মেনু',
    savedToDb: 'ডাটাবেসে সেভ হয়েছে',
    categories: {
      account: 'অ্যাকাউন্ট',
      accountDesc: 'প্রোফাইল এডিট, ছবি, ইউজারনেম, বায়ো ও যোগাযোগের তথ্য',
      security: 'সিকিউরিটি',
      securityDesc: 'পাসওয়ার্ড পরিবর্তন এবং লগইন অ্যাক্টিভিটি দেখুন',
      privacy: 'প্রাইভেসি',
      privacyDesc: 'প্রোফাইল, পোস্ট, মেসেজ, কল এবং ব্লক লিস্ট নিয়ন্ত্রণ করুন',
      notifications: 'নোটিফিকেশন',
      notificationsDesc: 'লাইক, কমেন্ট, ফলো, মেসেজ ও কলের অ্যালার্ট চালু/বন্ধ করুন',
      appearance: 'অ্যাপিয়ারেন্স',
      appearanceDesc: 'ডার্ক/লাইট মোড এবং বাংলা / English ভাষা নির্বাচন করুন',
      support: 'সাপোর্ট ও অ্যাকাউন্ট',
      supportDesc: 'হেল্প সেন্টার, সমস্যা রিপোর্ট, লগ আউট ও অ্যাকাউন্ট ডিলিট',
    },
    account: {
      editProfileTitle: 'প্রোফাইল এডিট করুন',
      editProfileDesc: 'পরিবর্তনগুলো স্থায়ীভাবে ডাটাবেসে সেভ হবে এবং সব জায়গায় আপডেট হবে।',
      profilePhoto: 'প্রোফাইল ছবি',
      uploadPhoto: 'ছবি পরিবর্তন করুন',
      fullName: 'পূর্ণ নাম',
      username: 'ইউজারনেম',
      usernameHint: 'অক্ষর, সংখ্যা, আন্ডারস্কোর বা ডট (৩–৩০ অক্ষর)',
      bio: 'বায়ো',
      work: 'কাজ / পেশা',
      location: 'ঠিকানা',
      saveProfile: 'প্রোফাইল সেভ করুন',
      saving: 'সেভ হচ্ছে...',
      accountInfoTitle: 'অ্যাকাউন্টের তথ্য',
      accountInfoDesc: 'আপনার ব্যক্তিগত ইমেইল ও ফোন নম্বর নিরাপদে সংরক্ষিত থাকে।',
      emailLabel: 'ইমেইল ঠিকানা',
      phoneLabel: 'ফোন নম্বর',
      dobLabel: 'জন্ম তারিখ',
      saveAccountInfo: 'তথ্য সেভ করুন',
      memberSince: 'সদস্য হয়েছেন',
    },
    security: {
      changePasswordTitle: 'পাসওয়ার্ড পরিবর্তন করুন',
      changePasswordDesc: 'নতুন পাসওয়ার্ড সেভ করার আগে বর্তমান পাসওয়ার্ড যাচাই করুন।',
      currentPassword: 'বর্তমান পাসওয়ার্ড',
      newPassword: 'নতুন পাসওয়ার্ড',
      confirmPassword: 'নতুন পাসওয়ার্ড নিশ্চিত করুন',
      updatePassword: 'পাসওয়ার্ড আপডেট করুন',
      loginActivityTitle: 'লগইন অ্যাক্টিভিটি',
      loginActivityDesc: 'যেসব ডিভাইস ও ব্রাউজার থেকে আপনার অ্যাকাউন্টে লগইন করা হয়েছে।',
      thisDevice: 'এই ডিভাইস',
      logOutSession: 'লগ আউট',
      logOutOthers: 'অন্য সব ডিভাইস থেকে লগ আউট',
      noSessions: 'এখনও কোনো লগইন সেশন রেকর্ড হয়নি।',
      activeNow: 'সক্রিয়',
      signedOut: 'লগ আউট করা হয়েছে',
    },
    privacy: {
      title: 'প্রাইভেসি কন্ট্রোল',
      desc: 'কে আপনার প্রোফাইল, পোস্ট দেখতে পারবে এবং মেসেজ বা কল করতে পারবে তা নির্ধারণ করুন।',
      profilePrivacy: 'প্রোফাইল প্রাইভেসি',
      profilePrivacyDesc: 'কে আপনার প্রোফাইল ও বিস্তারিত তথ্য দেখতে পারবে।',
      postPrivacy: 'পোস্ট প্রাইভেসি',
      postPrivacyDesc: 'নতুন পোস্টের জন্য ডিফল্ট দর্শক নির্ধারণ করুন।',
      whoCanMessage: 'কে আমাকে মেসেজ করতে পারবে',
      whoCanMessageDesc: 'নির্বাচিত দর্শকের বাইরের কেউ মেসেজ পাঠাতে পারবে না।',
      whoCanCall: 'কে আমাকে কল করতে পারবে',
      whoCanCallDesc: 'অডিও বা ভিডিও কল করার অনুমতি নিয়ন্ত্রণ করুন।',
      onlineStatus: 'অনলাইন স্ট্যাটাস দেখান',
      onlineStatusDesc: 'আপনি অনলাইনে থাকলে বন্ধুদের সবুজ চিহ্ন দেখাবে।',
      blockedPeople: 'ব্লক করা অ্যাকাউন্ট',
      blockedPeopleDesc: 'ব্লক করা ব্যক্তিরা আপনার প্রোফাইল বা পোস্ট দেখতে পারবে না।',
      noBlocked: 'আপনি কাউকে ব্লক করেননি।',
      unblock: 'আনব্লক করুন',
      options: {
        public: 'পাবলিক (সবাই)',
        friends: 'শুধু বন্ধু',
        private: 'প্রাইভেট (শুধু আমি)',
        only_me: 'শুধু আমি',
        everyone: 'সবাই',
        nobody: 'কেউ না',
      },
    },
    notifications: {
      title: 'নোটিফিকেশন সেটিংস',
      desc: 'প্রতিটি নোটিফিকেশন আলাদাভাবে চালু বা বন্ধ করুন। সাথে সাথে কার্যকর হবে।',
      like: 'লাইক ও রিঅ্যাকশন',
      likeDesc: 'কেউ আপনার পোস্টে লাইক বা রিঅ্যাক্ট করলে',
      comment: 'কমেন্ট ও রিপ্লাই',
      commentDesc: 'কেউ আপনার পোস্টে কমেন্ট বা রিপ্লাই করলে',
      follow: 'ফলো ও ফ্রেন্ড রিকোয়েস্ট',
      followDesc: 'কেউ আপনাকে ফলো করলে বা ফ্রেন্ড রিকোয়েস্ট পাঠালে',
      message: 'মেসেজ',
      messageDesc: 'নতুন মেসেজের নোটিফিকেশন',
      call: 'ইনকামিং কল',
      callDesc: 'অডিও ও ভিডিও কলের রিং এবং অ্যালার্ট দেখান',
    },
    appearance: {
      title: 'অ্যাপিয়ারেন্স ও ভাষা',
      desc: 'পুরো অ্যাপের থিম এবং ভাষা পরিবর্তন করুন। অ্যাপ রিস্টার্ট করলেও সেভ থাকবে।',
      themeTitle: 'থিম মোড',
      themeDesc: 'সাথে সাথে পুরো অ্যাপ লাইট বা ডার্ক মোডে পরিবর্তন করুন।',
      lightLabel: 'লাইট মোড',
      lightDesc: 'উজ্জ্বল ও পরিষ্কার দিনের থিম',
      darkLabel: 'ডার্ক মোড',
      darkDesc: 'রাতের ব্যবহারের জন্য আরামদায়ক ডার্ক থিম',
      languageTitle: 'ভাষা / Language',
      languageDesc: 'বাংলা বা English নির্বাচন করুন।',
      english: 'English',
      bangla: 'বাংলা (Bangla)',
    },
    support: {
      helpCenterTitle: 'হেল্প সেন্টার',
      helpCenterDesc: 'অ্যাকাউন্ট, প্রাইভেসি ও নিরাপত্তা সম্পর্কিত সাধারণ প্রশ্নের উত্তর।',
      reportTitle: 'সমস্যা রিপোর্ট করুন',
      reportDesc: 'কোনো বাগ বা সমস্যা সরাসরি আমাদের ডাটাবেসে জমা দিন।',
      categoryLabel: 'ক্যাটাগরি',
      subjectLabel: 'বিষয়',
      detailsLabel: 'বিস্তারিত লিখুন',
      submitReport: 'রিপোর্ট জমা দিন',
      myReportsTitle: 'আপনার পাঠানো রিপোর্টসমূহ',
      noReports: 'আপনি এখনও কোনো সমস্যা রিপোর্ট করেননি।',
      sessionTitle: 'অ্যাকাউন্ট অ্যাকশন',
      logoutBtn: 'লগ আউট',
      logoutDesc: 'এই ব্রাউজার থেকে আপনার অ্যাকাউন্ট লগ আউট করুন।',
      deleteTitle: 'অ্যাকাউন্ট স্থায়ীভাবে ডিলিট করুন',
      deleteDesc: 'আপনার প্রোফাইল, পোস্ট, স্টোরি, সেটিংস এবং অ্যাকাউন্ট ডাটাবেস থেকে স্থায়ীভাবে মুছে ফেলা হবে।',
      deleteBtn: 'অ্যাকাউন্ট ডিলিট করুন',
      deleteModalTitle: 'স্থায়ীভাবে অ্যাকাউন্ট ডিলিট করবেন?',
      deleteModalWarning: 'আপনার প্রোফাইল, পোস্ট, স্টোরি, সেটিংস এবং লগইন তথ্য ডাটাবেস থেকে চিরতরে মুছে যাবে। এটি আর ফিরিয়ে আনা যাবে না।',
      deleteTypePrompt: 'নিশ্চিত করতে নিচে DELETE লিখুন',
      cancel: 'বাতিল',
      confirmDelete: 'স্থায়ীভাবে ডিলিট করুন',
    },
  },
};

export function getAppStrings(language: AppLanguage): AppStrings {
  return language === 'bn' ? BN_STRINGS : EN_STRINGS;
}
