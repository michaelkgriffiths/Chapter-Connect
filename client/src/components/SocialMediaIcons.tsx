import { 
  FaFacebook, 
  FaInstagram, 
  FaTwitter, 
  FaTiktok, 
  FaSnapchatGhost 
} from "react-icons/fa";
import { cn } from "@/lib/utils";

interface SocialLinkProps {
  platform: string;
  url: string;
  className?: string;
}

export function SocialIcon({ platform, url, className }: SocialLinkProps) {
  const getIcon = () => {
    switch (platform.toLowerCase()) {
      case 'facebook':
        return { 
          icon: FaFacebook, 
          style: "bg-[#1877F2] text-white hover:bg-[#1877F2]/90 shadow-blue-500/20" 
        };
      case 'instagram':
        return { 
          icon: FaInstagram, 
          style: "bg-gradient-to-tr from-[#f09433] via-[#dc2743] to-[#bc1888] text-white hover:opacity-90 shadow-pink-500/20" 
        };
      case 'twitter':
        return { 
          icon: FaTwitter, 
          style: "bg-[#1DA1F2] text-white hover:bg-[#1DA1F2]/90 shadow-sky-500/20" 
        };
      case 'tiktok':
        return { 
          icon: FaTiktok, 
          style: "bg-black text-white hover:bg-black/90 shadow-slate-900/20" 
        };
      case 'snapchat':
        return { 
          icon: FaSnapchatGhost, 
          style: "bg-[#FFFC00] text-black hover:bg-[#FFFC00]/90 shadow-yellow-400/20" 
        };
      default:
        return { 
          icon: FaTwitter, 
          style: "bg-slate-200 text-slate-700" 
        };
    }
  };

  const { icon: Icon, style } = getIcon();

  return (
    <a
      href={url.startsWith('http') ? url : `https://${url}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "flex items-center justify-center w-10 h-10 rounded-full shadow-lg transition-all duration-300 hover:-translate-y-1 hover:shadow-xl",
        style,
        className
      )}
    >
      <Icon className="w-5 h-5" />
    </a>
  );
}
